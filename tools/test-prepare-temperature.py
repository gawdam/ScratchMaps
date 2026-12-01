import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds

spec = importlib.util.spec_from_file_location("prepare_temperature", Path(__file__).with_name("prepare-temperature.py"))
if spec is None or spec.loader is None:
    raise RuntimeError("Could not load temperature preprocessing.")
temperature = importlib.util.module_from_spec(spec)
spec.loader.exec_module(temperature)


class TemperaturePreparationTest(unittest.TestCase):
    def test_temperature_palette_clamps_and_keeps_missing_transparent(self):
        indices = temperature.temperature_indices(np.array([-80, -40, 0, 32, 50]), np.array([True, True, True, True, False]))
        np.testing.assert_array_equal(indices, [1, 1, 71, 127, 0])

    def test_masks_ocean_and_projects_temperature(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, countries, output = root / "source.tif", root / "countries.ts", root / "overlay.png"
            values = np.full((24, 48), 3032, dtype=np.uint16)
            values[:12, :24] = 2500
            values[12:, :24] = 65535
            with rasterio.open(source, "w", driver="GTiff", width=48, height=24, count=1,
                               dtype="uint16", crs="EPSG:4326", nodata=65535,
                               transform=from_bounds(-180, -90, 180, 90, 48, 24)) as raster:
                raster.scales = (0.1,)
                raster.offsets = (-273.15,)
                raster.write(values, 1)
            geometry = {"type": "Polygon", "coordinates": [[[-180, -90], [0, -90], [0, 90], [-180, 90], [-180, -90]]]}
            collection = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": geometry}]}
            countries.write_text("export const worldCountries: FeatureCollection = " + json.dumps(collection) + ";", encoding="utf-8")
            temperature.prepare(source, countries, output)
            with Image.open(output) as image:
                self.assertEqual(image.size, (4096, 4096))
                self.assertGreater(image.getpixel((1000, 1000)), 0)
                self.assertEqual(image.getpixel((3000, 1000)), 0)
                self.assertEqual(image.getpixel((1000, 3000)), 0)
                self.assertEqual(image.info["transparency"][0], 0)


if __name__ == "__main__":
    unittest.main()
