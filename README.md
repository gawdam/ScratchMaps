## Devvit Vibe Coding Template

> Experimental! Template may change!

A starter to build web applications on Reddit's developer platform

- [Devvit](https://developers.reddit.com/): A way to build and deploy immersive games on Reddit
- [Vite](https://vite.dev/): For compiling the webView
- [React](https://react.dev/): For UI
- [Hono](https://hono.dev/): For backend logic
- [TRPC](https://trpc.io/): Type safe RPCs from server to client
- [Tailwind](https://tailwindcss.com/): For styles
- [TypeScript](https://www.typescriptlang.org/): For type safety

## Getting Started

> Make sure you have Node 22 downloaded on your machine before running!

1. Run `npm create devvit@latest --template=vibe-coding`
2. Go through the installation wizard. You will need to create a Reddit account and connect it to Reddit developers
3. Copy the command on the success page into your terminal

## Commands

- `npm run dev`: Starts a development server where you can develop your application live on Reddit.
- `npm run build`: Builds your client and server projects
- `npm run deploy`: Uploads a new version of your app
- `npm run launch`: Publishes your app for review
- `npm run login`: Logs your CLI into Reddit
- `npm run type-check`: Type checks, lints, and prettifies your app

Client and server builds omit source maps to reduce upload size. Map geometry is compressed losslessly during the build and decompressed in the game client; the source datasets remain unchanged.

## Map data

- Mountain locations: [Natural Earth 1:10m elevation points](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_geography_regions_elevation_points.geojson), public domain. The bundled points are filtered to named mountains and ordered by Natural Earth's scale rank and elevation.
- Forest locations: [RESOLVE Ecoregions 2017](https://ecoregions.appspot.com/), Dinerstein et al., [An Ecoregion-Based Approach to Protecting Half the Terrestrial Realm](https://doi.org/10.1093/biosci/bix014), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled locations are representative points of ecoregions in the six forest biomes, not exact tree-cover observations. Points are ranked by approximate ecoregion area; forest biomes include dry forests.
- River names: [Natural Earth 1:10m rivers and lake centerlines](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_rivers_lake_centerlines.geojson), public domain. Named river label locations are sampled along the source lines.
- Capital cities: [Natural Earth 1:10m populated places](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_populated_places.geojson), public domain. The local snapshot includes Natural Earth's capital records and selected updates for Juba, Gitega, Dodoma, Porto-Novo, Sri Jayawardenepura Kotte, and Astana; some countries also have administrative seats shown.
- Population density: modified [GHS-POP R2023A, 2020 epoch](https://data.jrc.ec.europa.eu/dataset/2ff68a52-5b5b-4a22-8f40-c41da8332cfe), Schiavina, M., Freire, S., Carioli, A. and MacManus, K. (2026), European Commission Joint Research Centre; Pesaresi, M., Schiavina, M., Politis, P., Freire, S., Krasnodębska, K., Uhl, J. H., et al. (2024), [*Advances on the Global Human Settlement Layer by joint assessment of Earth Observation and population survey data*](https://doi.org/10.1080/17538947.2024.2390454), *International Journal of Digital Earth*, 17(1). [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This is a modeled 2020 estimate, not live population.
- Temperature: modified [CHELSA BIO01 v2.1, 1981–2010](https://www.chelsa-climate.org/datasets/chelsa_bioclim), Brun, P., Zimmermann, N. E., Hari, C., Pellissier, L. and Karger, D. N. (2022), [CHELSA-BIOCLIM+](https://doi.org/10.16904/envidat.332); [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). It shows modeled annual mean near-surface air temperature, not current weather. Blue and purple indicate colder areas, while yellow and red indicate warmer areas.

The population assets aggregate the [30-arc-second source raster](https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/GHS_POP_E2020_GLOBE_R2023A_4326_30ss/V1-0/) into approximately 0.1-degree density cells (about 11 km north-south). The density overlay divides population by estimated land area, then classifies and projects it to a 4096-square Web Mercator PNG. Its size is 460,845 bytes. A separate 0.2-degree, logarithmically quantized, compressed count grid estimates each snippet's population by summing overlapping cells and proportionally allocating partial cells by geographic area; the resulting number is approximate, particularly around snippet edges. Since the source uses zero for both ocean and unpopulated land, the app's Natural Earth country geometry supplies a sampled land mask for the density overlay; small islands and coastal detail may be missed, and approximately 0.11% of the source population falls in density cells without land in that mask.

To regenerate the assets, extract the 2020 GeoTIFF and run `python tools/prepare-population.py <input.tif> src/client/world-countries.ts src/client/population-2020.png src/client/population-counts-2020.bin.gz`. The compressed counts are bundled into a lazily loaded JavaScript module so the client does not depend on serving a separate gzip file. The preprocessing tool requires NumPy, Pillow, Rasterio, and a compatible Affine installation; `python tools/test-prepare-population.py` runs its focused tests.

The temperature overlay averages the [CHELSA BIO01 GeoTIFF](https://os.unil.cloud.switch.ch/chelsa02/chelsa/global/bioclim/bio01/1981-2010/CHELSA_bio01_1981-2010_V.2.1.tif) to roughly 0.083-degree cells, masks the ocean with Natural Earth country geometry, and projects the result to a 4096-square Web Mercator PNG (758,586 bytes). Small islands and areas absent from the source or mask may be missing. Regenerate it with `python tools/prepare-temperature.py <input.tif> src/client/world-countries.ts src/client/temperature-1981-2010.png`; run `python tools/test-prepare-temperature.py` for its focused tests.

The datasets are reduced to local point data; the map makes no runtime requests for them. Below zoom 5, markers are spaced according to the viewport and appear progressively as you zoom in. At zoom 5 and above, all onscreen landmark records are shown.

The **Names** filter controls country names and, above zoom 5, river, mountain, and capital names. River, mountain, and capital names follow their respective layer filters. Forests remain visible as icons without individual names. Country and river labels are spaced to limit overlap.

The map filter's **Map font** selector switches labels between IM Fell English (atlas), Lora (serif), and Nunito (sans-serif). These fonts are bundled via Fontsource under the SIL Open Font License; the game UI retains its handwritten font.

The map filters also contain land and ocean color pickers. These update the map, lakes, and current snippet without starting a new round; the optional country-color layer overlays the selected land color with the original multicolor palette. Ocean contours follow coastlines, while shaded edges accent country borders.

The Cartographer's Brass & Vellum palette uses parchment land, sea-teal water, walnut ink, brass accents, and vermilion actions and scratch foil. Brush selectors have matching outer circles; their inner dots match the displayed eraser size.

## Location challenge

The splash uses Plop UI components and fonts; Leaflet's native map controls use matching Plop UI colors and sticker styling.

The location challenge shows a random land snippet covering a zoom-5 map area, excluding Antarctica, all-ocean snippets, and snippets crossing the date line. Capital markers appear without names in the snippet when the Capitals filter is enabled. The land survey shows the approximate whole-number ocean percentage, number of intersecting countries, and estimated 2020 population rounded to the nearest 0.1 million; its information panel also lists mountain and forest landmark centers. Lakes count as land, and the survey counts features even if their map layers are hidden. Drag a hint onto the snippet, or open its description and select **Use hint**, to show country colors for 500 base points, estimated population density for 100 base points, or average temperature for 500 base points. After purchase, press its icon to toggle it on or off. Hints are visible only in revealed areas of the snippet; population and temperature also appear on the world map. Temperature is drawn above population where both are active; both sit beneath country colors and map details. Each hint is charged once per round and resets with a new snippet. Hints do not scratch the cover. Before purchasing the color hint, the snippet follows the country colors filter; afterward, the hint controls snippet colors independently of that filter. The snippet's high-resolution background, colors, and foreground are rendered separately, with foreground variants for rivers and landmarks. The cover starts with a small opening around the X. Drag across the striped red cover to scratch it away with a paper-scratching sound. Click the snippet to enlarge it, choose an eraser size using the circles, or select **Reveal map** to uncover it entirely. Then click the world map and submit your guess to reveal the location and distance. A translucent rounded box with a red border keeps the snippet's geographic footprint as you zoom. Choose **New snippet** in the enlarged view for another round.

The base score is 5,000 within 30 km of the target; beyond that it decays as `round(5000 × e^(-(distance in km - 30) / 2000))`. Hint costs are subtracted from the base, floored at zero, before applying the multiplier. The striped bar above the enlarged snippet shows the remaining cover relative to the initially covered area; the opening around the X does not reduce the initial multiplier. The multiplier is `1 + (e^remaining fraction - 1) / (e - 1)`, rounded to two decimal places. It falls from 2x when untouched to 1x when fully revealed, with the first scratches costing more than later scratches. Submitting locks in the displayed multiplier and multiplies the base score, for a final score of up to 10,000.

## MCP Integration

If you'd like to use the Devvit MCP server, please visit: https://developers.reddit.com/docs/next/guides/ai
