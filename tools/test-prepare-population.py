import importlib.util
import gzip
import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds

spec = importlib.util.spec_from_file_location("prepare_population", Path(__file__).with_name("prepare-population.py"))
if spec is None or spec.loader is None:
    raise RuntimeError("Could not load population preprocessing.")
population = importlib.util.module_from_spec(spec)
spec.loader.exec_module(population)


class PopulationPreparationTest(unittest.TestCase):
    def test_area_varies_by_latitude(self):
        area = population.row_areas_km2(90, 1, 0, 180)
        self.assertGreater(area[90], area[0] * 50)
        self.assertAlmostEqual(area.sum() * 360, 4 * np.pi * population.EARTH_RADIUS_KM**2, places=5)

    def test_zero_and_missing_are_distinct(self):
        density = np.array([0, 0, 0.5, 1, 10, 100, 1000, 5000])
        result = population.classify_density(density, np.array([False, True, True, True, True, True, True, True]))
        np.testing.assert_array_equal(result, [0, 1, 2, 3, 4, 5, 6, 7])

    def test_prepares_masked_global_raster(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "population.tif"
            countries = Path(directory) / "world-countries.ts"
            output = Path(directory) / "population.png"
            counts = Path(directory) / "counts.gz"
            data = np.zeros((24, 48), dtype=np.float32)
            data[:12, :12] = 1_000_000 / 9
            with rasterio.open(source, "w", driver="GTiff", width=48, height=24, count=1,
                               dtype="float32", crs="EPSG:4326",
                               transform=from_bounds(-180, -90, 180, 90, 48, 24)) as raster:
                raster.write(data, 1)
            geometry = {"type": "Polygon", "coordinates": [[[-180, -90], [0, -90], [0, 90], [-180, 90], [-180, -90]]]}
            collection = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": geometry}]}
            countries.write_text("export const worldCountries: FeatureCollection = " + json.dumps(collection) + ";", encoding="utf-8")
            population.prepare(source, countries, output, counts)
            binary = gzip.decompress(counts.read_bytes())
            columns, rows, west, north, step = struct.unpack("<IIddd", binary[:32])
            self.assertEqual((columns, rows, west, north, step), (2, 1, -180, 90, 180))
            counts_decoded = np.expm1(np.frombuffer(binary[32:], dtype="<u2").astype(float) / population.COUNT_SCALE)
            np.testing.assert_allclose(counts_decoded, [16_000_000, 0], rtol=0.0005)
            with Image.open(output) as image:
                self.assertEqual(image.size, (4096, 4096))
                self.assertNotEqual(image.getpixel((1000, 2048)), 0)
                self.assertEqual(image.getpixel((3000, 2048)), 0)
                self.assertNotEqual(image.getpixel((500, 1000)), image.getpixel((1500, 1000)))
                self.assertEqual(image.info["transparency"][0], 0)


if __name__ == "__main__":
    unittest.main()
