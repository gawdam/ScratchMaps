"""Build a compact Web Mercator population-density bracket overlay from GHS-POP 2020."""

import argparse
import gzip
import json
import math
import struct
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from PIL import Image
from rasterio.features import rasterize
from rasterio.windows import Window

FACTOR = 12
COUNT_FACTOR = 24
MASK_SCALE = 3
OUTPUT_SIZE = 4096
COUNT_SCALE = 2048
EARTH_RADIUS_KM = 6371.0088
THRESHOLDS = (1, 10, 100, 1000, 5000)
COLORS = (
    (0, 0, 0, 0),
    (250, 234, 180, 95),
    (250, 234, 180, 95),
    (240, 178, 78, 165),
    (227, 127, 58, 185),
    (196, 74, 48, 205),
    (196, 74, 48, 205),
    (196, 74, 48, 205),
)


def row_areas_km2(top: float, resolution: float, first_row: int, count: int) -> np.ndarray:
    edges = np.deg2rad(top - np.arange(first_row, first_row + count + 1) * resolution)
    return EARTH_RADIUS_KM**2 * math.radians(resolution) * (np.sin(edges[:-1]) - np.sin(edges[1:]))


def classify_density(density: np.ndarray, valid: np.ndarray) -> np.ndarray:
    result = np.zeros(density.shape, dtype=np.uint8)
    positive = valid & (density > 0)
    result[valid] = 1
    result[positive] = 2 + np.searchsorted(THRESHOLDS, density[positive], side="right")
    return result


def prepare(source: Path, countries: Path, output: Path, counts_output: Path) -> None:
    text = countries.read_text(encoding="utf-8")
    prefix = "export const worldCountries: FeatureCollection = "
    if prefix not in text:
        raise ValueError("Could not find the country geometry.")
    collection = json.loads(text.split(prefix, 1)[1].strip().rstrip(";"))
    geometries = [feature["geometry"] for feature in collection["features"] if feature["geometry"]]
    with rasterio.open(source) as raster:
        width, height = raster.width, raster.height
        if raster.count != 1 or raster.crs is None or raster.crs.to_epsg() != 4326:
            raise ValueError("Expected a single-band WGS84 GHS-POP raster.")
        transform = raster.transform
        if transform.b != 0 or transform.d != 0 or transform.a <= 0 or not math.isclose(transform.e, -transform.a):
            raise ValueError("Expected north-up square geographic pixels.")
        if raster.nodata is not None:
            raise ValueError("Expected the GHS-POP global raster with zero-valued ocean and no no-data value.")
        rows = math.ceil(height / FACTOR)
        columns = math.ceil(width / FACTOR)
        mask_factor = FACTOR // MASK_SCALE
        mask_transform = transform * Affine.scale(MASK_SCALE)
        land_mask = rasterize(
            geometries, out_shape=(rows * mask_factor, columns * mask_factor),
            transform=mask_transform, fill=0, default_value=1, dtype="uint8",
        )
        grid = np.zeros((rows, columns), dtype=np.uint8)
        count_rows = math.ceil(height / COUNT_FACTOR)
        count_columns = math.ceil(width / COUNT_FACTOR)
        counts = np.zeros((count_rows, count_columns), dtype="<f4")
        total_population = 0.0
        unmapped_population = 0.0
        for row in range(rows):
            first = row * FACTOR
            count = min(FACTOR, height - first)
            values = raster.read(1, window=Window(0, first, width, count))
            if np.any(values < 0) or not np.all(np.isfinite(values)):
                raise ValueError("Population raster contains invalid values.")
            padded = np.zeros((FACTOR, columns * FACTOR), dtype=np.float64)
            padded[:count, :width] = values
            population = padded.reshape(FACTOR, columns, FACTOR).sum(axis=(0, 2))
            count_ratio = COUNT_FACTOR // FACTOR
            padded_population = np.pad(population, (0, count_columns * count_ratio - columns))
            counts[row // count_ratio] += padded_population.reshape(count_columns, count_ratio).sum(axis=1)
            first_mask_row = row * mask_factor
            areas = row_areas_km2(transform.f, transform.a * MASK_SCALE, first_mask_row, mask_factor)[:, None]
            mask = land_mask[first_mask_row:first_mask_row + mask_factor]
            area = (mask * areas).reshape(mask_factor, columns, mask_factor).sum(axis=(0, 2))
            density = np.divide(population, area, out=np.zeros_like(population), where=area > 0)
            grid[row] = classify_density(density, area > 0)
            total_population += float(population.sum())
            unmapped_population += float(population[area == 0].sum())

    pixel = np.arange(OUTPUT_SIZE) + 0.5
    longitudes = pixel * 360 / OUTPUT_SIZE - 180
    latitudes = np.rad2deg(np.arctan(np.sinh(math.pi * (1 - 2 * pixel / OUTPUT_SIZE))))
    x = np.floor((longitudes - transform.c) / (transform.a * FACTOR)).astype(int)
    y = np.floor((transform.f - latitudes) / (transform.a * FACTOR)).astype(int)
    mask_x = np.floor((longitudes - transform.c) / (transform.a * MASK_SCALE)).astype(int)
    mask_y = np.floor((transform.f - latitudes) / (transform.a * MASK_SCALE)).astype(int)
    image_data = grid[y[:, None], x[None, :]].copy()
    image_data[land_mask[mask_y[:, None], mask_x[None, :]] == 0] = 0
    image = Image.fromarray(image_data, mode="P")
    palette = [channel for color in COLORS for channel in color[:3]]
    image.putpalette(palette + [0] * (768 - len(palette)))
    image.info["transparency"] = bytes(color[3] for color in COLORS)
    output.parent.mkdir(parents=True, exist_ok=True)
    image.save(output, optimize=True)
    header = struct.pack("<IIddd", count_columns, count_rows, transform.c, transform.f, transform.a * COUNT_FACTOR)
    counts_output.parent.mkdir(parents=True, exist_ok=True)
    encoded_counts = np.rint(np.log1p(counts.astype(np.float64)) * COUNT_SCALE)
    if np.any(encoded_counts > np.iinfo(np.uint16).max):
        raise ValueError("Population count exceeds the encoding range.")
    counts_output.write_bytes(gzip.compress(header + encoded_counts.astype("<u2").tobytes(), compresslevel=9, mtime=0))
    print(f"Input: {width}x{height}, no-data: {raster.nodata}; aggregate grid: {columns}x{rows} ({transform.a * FACTOR:.4f} degrees)")
    print(f"Estimated total: {total_population:,.0f}; outside coarse land mask: {unmapped_population:,.0f}")
    print(f"Output: {OUTPUT_SIZE}x{OUTPUT_SIZE}, {output.stat().st_size:,} bytes")
    print(f"Population counts: {counts_output.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Extracted global GHS-POP 2020 GeoTIFF")
    parser.add_argument("countries", type=Path, help="App's world-countries.ts geometry")
    parser.add_argument("output", type=Path, help="Output PNG")
    parser.add_argument("counts_output", type=Path, help="Output compressed count grid")
    args = parser.parse_args()
    prepare(args.source, args.countries, args.output, args.counts_output)
