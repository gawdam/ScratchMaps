"""Prepare a compact Web Mercator overlay from CHELSA BIO01 annual temperatures."""

import argparse
import json
import math
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize

OUTPUT_SIZE = 4096
DOWNSAMPLE = 10
MIN_TEMPERATURE = -40
MAX_TEMPERATURE = 32
COLOR_STOPS = (
    (-40, (237, 159, 241)),
    (-25, (85, 52, 160)),
    (-15, (25, 68, 182)),
    (0, (33, 170, 226)),
    (10, (21, 166, 82)),
    (17, (236, 218, 37)),
    (25, (242, 125, 19)),
    (32, (200, 39, 27)),
)


def temperature_indices(temperatures: np.ndarray, valid: np.ndarray) -> np.ndarray:
    scaled = (temperatures - MIN_TEMPERATURE) / (MAX_TEMPERATURE - MIN_TEMPERATURE)
    indices = np.rint(np.clip(scaled, 0, 1) * 126).astype(np.uint8) + 1
    indices[~valid] = 0
    return indices


def prepare(source: Path, countries: Path, output: Path) -> None:
    prefix = "export const worldCountries: FeatureCollection = "
    text = countries.read_text(encoding="utf-8")
    if prefix not in text:
        raise ValueError("Could not find the country geometry.")
    collection = json.loads(text.split(prefix, 1)[1].strip().rstrip(";"))
    geometries = [feature["geometry"] for feature in collection["features"] if feature["geometry"]]
    with rasterio.open(source) as raster:
        if raster.count != 1 or raster.crs is None or raster.crs.to_epsg() != 4326:
            raise ValueError("Expected a single-band WGS84 CHELSA raster.")
        if raster.nodata is None or not math.isclose(raster.scales[0], 0.1) or not math.isclose(raster.offsets[0], -273.15):
            raise ValueError("Expected CHELSA BIO01 temperatures with scale 0.1 and offset -273.15.")
        transform = raster.transform
        if transform.b != 0 or transform.d != 0 or transform.a <= 0 or transform.e >= 0:
            raise ValueError("Expected a north-up geographic raster.")
        width = math.ceil(raster.width / DOWNSAMPLE)
        height = math.ceil(raster.height / DOWNSAMPLE)
        grid_transform = transform * Affine.scale(raster.width / width, raster.height / height)
        values = raster.read(1, out_shape=(height, width), masked=True, resampling=Resampling.average)
        land = rasterize(geometries, out_shape=(height, width), transform=grid_transform, dtype="uint8")
        temperatures = values.data.astype(np.float32) * raster.scales[0] + raster.offsets[0]
        valid = ~np.ma.getmaskarray(values) & (land != 0)
        grid = temperature_indices(temperatures, valid)

    pixel = np.arange(OUTPUT_SIZE) + 0.5
    longitudes = pixel * 360 / OUTPUT_SIZE - 180
    latitudes = np.rad2deg(np.arctan(np.sinh(math.pi * (1 - 2 * pixel / OUTPUT_SIZE))))
    x = np.floor((longitudes - grid_transform.c) / grid_transform.a).astype(int)
    y = np.floor((latitudes - grid_transform.f) / grid_transform.e).astype(int)
    valid_x = (x >= 0) & (x < width)
    valid_y = (y >= 0) & (y < height)
    image_data = grid[np.clip(y, 0, height - 1)[:, None], np.clip(x, 0, width - 1)[None, :]].copy()
    image_data[~valid_y, :] = 0
    image_data[:, ~valid_x] = 0
    palette = [0, 0, 0]
    temperatures = np.linspace(MIN_TEMPERATURE, MAX_TEMPERATURE, 127)
    for temperature in temperatures:
        for channel in range(3):
            palette.append(round(np.interp(temperature, [stop[0] for stop in COLOR_STOPS], [stop[1][channel] for stop in COLOR_STOPS])))
    image = Image.fromarray(image_data, mode="P")
    image.putpalette(palette + [0] * (768 - len(palette)))
    image.info["transparency"] = bytes([0] + [205] * 127)
    output.parent.mkdir(parents=True, exist_ok=True)
    image.save(output, optimize=True)
    print(f"Source: {raster.width}x{raster.height}; averaged grid: {width}x{height}")
    print(f"Output: {OUTPUT_SIZE}x{OUTPUT_SIZE}, {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="CHELSA BIO01 1981-2010 GeoTIFF")
    parser.add_argument("countries", type=Path, help="App's world-countries.ts geometry")
    parser.add_argument("output", type=Path, help="Output PNG")
    args = parser.parse_args()
    prepare(args.source, args.countries, args.output)
