# Public Toilet Finder · Kiel

An interactive map of **39 public toilet locations around Kiel**. Click a marker or choose a facility from the keyboard-accessible list to see access, wheelchair information, opening hours, and the recorded charge or fee status. The app marks unavailable details as unknown or not provided.

The frontend uses Vue 3, TypeScript, Vite, and OpenLayers. GeoServer serves the toilet features through WFS and a rendered map layer through WMS.

## 1. Get the project

Install Git, Node.js (22.12+ on the 22.x line, or a compatible newer version), and GeoServer. The local setup was tested with GeoServer 3.0.1. Choose the default sample data directory during GeoServer setup to include the Natural Earth layer used by this project. [GeoServer Windows installation guide](https://docs.geoserver.org/3.0.x/en/user/installation/win_installer/)

Open PowerShell and run the following. Paste the URL of this repository when prompted.

```powershell
$repoUrl = Read-Host 'Paste the Git repository URL'
git clone $repoUrl kiel-toilet-finder
Set-Location -LiteralPath '.\kiel-toilet-finder'
node --version
npm.cmd ci
```

The repository includes the files needed to load the dataset.

| File | Purpose |
| --- | --- |
| `data/kiel-toilets.overpass` | Reproducible query for OpenStreetMap toilet nodes within the Kiel bounding box |
| `data/kiel-toilets.geojson` | Exported points and their source attributes |
| `data/toilets.gpkg` | GeoPackage to publish in GeoServer |

## 2. Configure GeoServer

Start GeoServer and keep it running on **port 8080**. From the project folder, run the commands below to copy the GeoPackage’s file URI and open the admin page.

```powershell
$file = (Resolve-Path -LiteralPath '.\data\toilets.gpkg' -ErrorAction Stop).Path
([uri]$file).AbsoluteUri | Set-Clipboard
Start-Process 'http://localhost:8080/geoserver/web/'
```

Sign in with your own GeoServer administrator account.

1. In **Workspaces**, create `germany` with namespace URI `https://example.org/germany`, or select the existing workspace.
2. Go to **Stores → Add new Store → GeoPackage** under **Vector Data Sources**. Select workspace `germany`, name the store `kiel_toilets`, and paste the copied URI into **database**. Leave the database password empty, enable **read_only**, and click **Save**. GeoServer must have read access to the file.
3. Click **Publish** next to `germany_clean_geom`. Keep the native and declared CRS at `EPSG:4326`. Under **Bounding Boxes**, click **Compute from data**, then **Compute from native bounds**. Keep the layer enabled and advertised, then save it.
4. In **Layers**, check that `ne:countries` is available for the WMS overlay. It comes with GeoServer’s sample data. If your installation uses a data directory without sample layers, add the Natural Earth layer or change `LAYERS` in `src/components/ToiletMap.vue` to a WMS layer you have published. [GeoServer GeoPackage guide](https://docs.geoserver.org/latest/en/user/gettingstarted/geopkg-quickstart/)

Verify the toilet service before starting the frontend:

```powershell
$wfs = 'http://localhost:8080/geoserver/germany/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=germany%3Agermany_clean_geom&outputFormat=application%2Fjson'
$result = Invoke-RestMethod -Uri $wfs -ErrorAction Stop
"Type: $($result.type) | Toilet features: $($result.features.Count)"
```

Expected output is `Type: FeatureCollection | Toilet features: 39`.

## 3. Run the app

```powershell
npm.cmd run dev
```

Open the **Local** address printed in the terminal, normally `http://localhost:5173/`. Leave both Vite and GeoServer running. Vite forwards requests beginning with `/geoserver` to `http://localhost:8080`.

Choose a public toilet and press **Show details** to locate it on the map, or zoom to Kiel and click a marker. To use the app with a keyboard, press **Tab** to reach the selector, use the arrow keys to choose a toilet, then **Tab** to **Show details** and press **Enter**. **Escape** closes the popup and returns focus to the selector.

To verify the WMS response through the app, run this in a second terminal while Vite is running on port 5173:

```powershell
$wms = 'http://localhost:5173/geoserver/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ne:countries&STYLES=&SRS=EPSG:4326&BBOX=10.04,54.27,10.23,54.40&WIDTH=400&HEIGHT=300&FORMAT=image/png'
curl.exe --silent --show-error --output NUL --write-out "WMS: HTTP %{http_code} | %{content_type}\n" $wms
```

Expected output is `WMS: HTTP 200 | image/png`. If Vite chose a different port, use the printed port in the URL.

## 4. Build and check

```powershell
npx.cmd --no-install eslint src vite.config.ts
npm.cmd run build
```

The first command uses the Dataport shared ESLint configuration. The second checks TypeScript and builds the app into `dist/`. To serve that build on a different host, configure the host to proxy `/geoserver` to a reachable GeoServer.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| GeoServer admin page is unreachable | Start GeoServer and confirm that it listens on port 8080. |
| WFS returns an error | Check the store path, publication status, and exact layer name `germany:germany_clean_geom`. |
| WFS returns 39 features but the app has no markers | Test the same WFS URL through Vite by replacing port 8080 with the port printed by Vite. Zoom to Kiel or use the toilet selector. |
| WMS returns XML instead of a PNG | Read the GeoServer error and check that `ne:countries` is published, or use your configured WMS layer in the test URL. |
| A popup field says **Unknown** or **Not provided** | The corresponding OpenStreetMap attribute is missing for that facility. |

## Verification and accessibility

- WFS returned 39 features, WMS returned a PNG through Vite, and facility details were verified in the popup.
- Dataport ESLint and the production build passed.
- Chrome Lighthouse reported **100/100 for Accessibility** on the local app. Manual keyboard and Windows Narrator checks were also performed.

## Credits
Toilet data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
