<template>
	<div class="toilet-app">
		<header
			class="app-header"
			role="banner"
		>
			<h1>🚻 Public Toilet Finder 🗺️</h1>
		</header>
		<p
			v-if="loadError"
			class="load-error"
			role="alert"
		>
			{{ loadError }}
		</p>

		<form
			class="toilet-picker"
			@submit.prevent="openSelectedToilet"
		>
			<label for="toilet-select">Choose a public toilet</label>
			<select
				id="toilet-select"
				ref="toiletSelect"
				v-model="selectedToilet"
				:disabled="!toilets.length"
			>
				<option
					value=""
					disabled
				>
					{{ loadError ? 'Toilets unavailable' : 'Select a toilet' }}
				</option>
				<option
					v-for="(toilet, index) in toilets"
					:key="index"
					:value="String(index)"
				>
					{{ String(index + 1) }}. {{ readText(toilet.get('name'), 'Public Toilet') }}
				</option>
			</select>
			<button
				type="submit"
				:disabled="selectedToilet === ''"
			>
				Show details
			</button>
		</form>

		<div class="map-workspace">
			<!-- Map Area -->
			<section
				id="map"
				class="map-container"
				aria-label="Map showing toilets"
				tabindex="0"
			/>

			<!-- Popup for feature info -->
			<section
				id="popup"
				class="ol-popup"
				role="dialog"
				aria-live="polite"
			/>

			<!-- Navigation Panel -->
			<nav
				v-if="instructions.length"
				id="nav-panel"
				class="nav-panel"
				aria-label="Navigation Instructions"
			>
				<button
					ref="navigationToggle"
					class="toggle-nav"
					:aria-expanded="showNav"
					aria-controls="navigation-directions"
					@click="showNav = !showNav"
				>
					{{ showNav ? 'Hide' : 'Show' }} Navigation
				</button>
				<div
					v-show="showNav"
					id="navigation-directions"
				>
					<h3>Navigation</h3>
					<ol>
						<li
							v-for="(instruction, index) in instructions"
							:key="index"
						>
							{{ instruction }}
						</li>
					</ol>
				</div>
			</nav>
		</div>
	</div>
</template>

<script setup lang="ts">
import { ref, shallowRef, onMounted, nextTick } from 'vue'
import Map from 'ol/Map'
import View from 'ol/View'
import TileLayer from 'ol/layer/Tile'
import ImageLayer from 'ol/layer/Image'
import ImageWMS from 'ol/source/ImageWMS'
import OSM from 'ol/source/OSM'
import VectorSource from 'ol/source/Vector'
import VectorLayer from 'ol/layer/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import Overlay from 'ol/Overlay'
import Feature from 'ol/Feature'
import { Point, LineString } from 'ol/geom'
import { Style, Icon, Circle, Fill, Stroke } from 'ol/style'
import { fromLonLat, toLonLat } from 'ol/proj'
import 'ol/ol.css'

function hasInstruction (value: unknown): value is { instruction: string } {
	return typeof value === 'object' && value !== null &&
		'instruction' in value && typeof value.instruction === 'string'
}

function readText (value: unknown, fallback: string): string {
	return typeof value === 'string' && value.trim() !== '' ? value : fallback
}

function getWalkingRouteOrigin (): Promise<GeolocationCoordinates> {
	return new Promise((resolve, reject) => {
		if (!('geolocation' in navigator)) {
			reject(new Error('This browser cannot provide your location for walking directions.'))
			return
		}

		navigator.geolocation.getCurrentPosition(({ coords }) => { resolve(coords) }, (error) => {
			const message = error.code === error.PERMISSION_DENIED
				? 'Location access is blocked. Allow location access in your browser, then select Navigate again.'
				: 'Could not find your location. Check your device location settings, then select Navigate again.'
			reject(new Error(message))
		}, { timeout: 10000 })
	})
}

// ---------------- STATE ----------------
const instructions = ref<string[]>([])
const showNav = ref(true)
const navigationToggle = ref<HTMLButtonElement | null>(null)
const loadError = ref('')
const toilets = shallowRef<Feature[]>([])
const selectedToilet = ref('')
const toiletSelect = ref<HTMLSelectElement | null>(null)
let showSelectedOnMap: ((feature: Feature) => void) | undefined

function openSelectedToilet () {
	if (selectedToilet.value === '') { return }
	const feature = toilets.value[Number(selectedToilet.value)]
	if (feature) { showSelectedOnMap?.(feature) }
}

// ---------------- ROUTE LAYER ----------------
const routeSource = new VectorSource()
const routeLayer = new VectorLayer({
	source: routeSource,
	style: new Style({
		stroke: new Stroke({
			color: '#0077ff',
			width: 4,
		}),
	}),
})

// ---------------- POLYLINE DECODER ----------------
function decodePolyline (encoded: string, precision = 1e6): [number, number][] {
	const coordinates: [number, number][] = []
	let index = 0
	let lat = 0
	let lng = 0

	while (index < encoded.length) {
		let result = 0
		let shift = 0
		let b: number
		do {
			b = encoded.charCodeAt(index++) - 63
			result |= (b & 0x1f) << shift
			shift += 5
		} while (b >= 0x20)
		const deltaLat = (result & 1) ? ~(result >> 1) : (result >> 1)
		lat += deltaLat

		result = 0
		shift = 0
		do {
			b = encoded.charCodeAt(index++) - 63
			result |= (b & 0x1f) << shift
			shift += 5
		} while (b >= 0x20)
		const deltaLon = (result & 1) ? ~(result >> 1) : (result >> 1)
		lng += deltaLon

		coordinates.push([lat / precision, lng / precision])
	}
	return coordinates
}

// ---------------- MOUNT MAP ----------------
onMounted(() => {
	const popupEl = document.getElementById('popup') as HTMLElement
	const popupOverlay = new Overlay({
		element: popupEl,
		positioning: 'bottom-center',
		offset: [0, -10],
	})

	const toiletsSource = new VectorSource()
	const toiletsLayer = new VectorLayer({
		source: toiletsSource,
		style: new Style({
			image: new Icon({
				src: '/toilet.png',
				scale: 0.05,
				anchor: [0.5, 1],
			}),
		}),
	})

	const wmsLayer = new ImageLayer({
		source: new ImageWMS({
			url: '/geoserver/wms',
			params: { LAYERS: 'ne:countries' },
			ratio: 1,
			serverType: 'geoserver',
		}),
		opacity: 0.6,
	})

	const userLocationSource = new VectorSource()
	const userLocationLayer = new VectorLayer({
		source: userLocationSource,
		style: new Style({
			image: new Circle({
				radius: 8,
				fill: new Fill({ color: 'blue' }),
				stroke: new Stroke({ color: 'white', width: 2 }),
			}),
		}),
	})

	const map = new Map({
		target: 'map',
		layers: [
			new TileLayer({ source: new OSM() }),
			wmsLayer,
			toiletsLayer,
			userLocationLayer,
			routeLayer,
		],
		overlays: [popupOverlay],
		view: new View({
			center: fromLonLat([10.14, 54.33]),
			zoom: 12,
		}),
	})

	let routeRequest: AbortController | undefined

	fetch(
		'/geoserver/germany/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=germany:germany_clean_geom&outputFormat=application/json&maxFeatures=50000',
	)
		.then((response) => {
			if (!response.ok) { throw new Error(`WFS returned HTTP ${String(response.status)}`) }
			return response.json()
		})
		.then((json) => {
			const features = new GeoJSON({
				dataProjection: 'EPSG:4326',
				featureProjection: 'EPSG:3857',
			}).readFeatures(json)
			toiletsSource.addFeatures(features)
			toilets.value = features
		})
		.catch((error: unknown) => {
			const message = error instanceof Error ? error.message : 'Request failed'
			loadError.value = 'Could not load toilets from GeoServer. ' + message
		})

	async function drawRoute (uLat: number, uLon: number, tLat: number, tLon: number, signal: AbortSignal) {
		const req = {
			locations: [
				{ lat: uLat, lon: uLon },
				{ lat: tLat, lon: tLon },
			],
			costing: 'pedestrian',
			directions_options: { units: 'kilometers' },
		}

		const valhallaUrl = 'https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(req))

		const res = await fetch(valhallaUrl, { signal })
		if (!res.ok) { throw new Error(`Routing failed (${String(res.status)})`) }
		const data: unknown = await res.json()
		if (typeof data !== 'object' || data === null || !('trip' in data)) {
			throw new Error('Missing routing trip')
		}
		const trip = data.trip
		if (typeof trip !== 'object' || trip === null || !('legs' in trip) || !Array.isArray(trip.legs)) {
			throw new Error('Missing routing legs')
		}
		const leg: unknown = trip.legs[0]
		if (typeof leg !== 'object' || leg === null || !('shape' in leg) || typeof leg.shape !== 'string' ||
			!('maneuvers' in leg) || !Array.isArray(leg.maneuvers) || !leg.maneuvers.every(hasInstruction)) {
			throw new Error('Invalid routing leg')
		}
		const { shape, maneuvers } = leg

		const coords = decodePolyline(shape).map(([lat, lon]) => fromLonLat([lon, lat]))
		const line = new LineString(coords)
		return { line, directions: maneuvers.map((m) => m.instruction) }
	}

	function showToilet (feature: Feature, returnFocus: HTMLElement | null, centerMap = false) {
		const geometry = feature.getGeometry()
		if (!(geometry instanceof Point)) { return }
		routeRequest?.abort()
		while (popupEl.firstChild) { popupEl.removeChild(popupEl.firstChild) }

		const propsRaw = feature.getProperties() as Record<string, unknown>
		const name = readText(propsRaw.name, 'Public Toilet')
		const access = readText(propsRaw.access, 'Unknown')
		const wheelchair = readText(propsRaw.wheelchair, 'Unknown')
		const hours = readText(propsRaw.opening_hours, 'Not provided')
		const fee = readText(propsRaw.charge, readText(propsRaw.fee, 'Unknown'))
		const coordinate = geometry.getCoordinates()
		const [toiletLon, toiletLat] = toLonLat(coordinate)

		const title = document.createElement('h3')
		title.textContent = name
		title.className = 'popup-title'
		title.setAttribute('tabindex', '-1')

		const details = document.createElement('div')
		details.className = 'popup-details'
		for (const [label, value] of Object.entries({ Access: access, Wheelchair: wheelchair, Hours: hours, Fee: fee })) {
			const row = document.createElement('p')
			row.textContent = label + ': ' + value
			details.appendChild(row)
		}

		const buttonWrap = document.createElement('div')
		buttonWrap.className = 'popup-actions'

		const closeButton = document.createElement('button')
		closeButton.type = 'button'
		closeButton.textContent = 'Close details'
		const closeDetails = () => {
			routeRequest?.abort()
			popupOverlay.setPosition(undefined)
			popupEl.onkeydown = null
			returnFocus?.focus()
		}
		closeButton.addEventListener('click', closeDetails)
		popupEl.onkeydown = (event) => {
			if (event.key === 'Escape') {
				event.preventDefault()
				closeDetails()
			}
		}

		const navigateButton = document.createElement('button')
		navigateButton.type = 'button'
		navigateButton.id = 'navigate-btn'
		navigateButton.textContent = 'Navigate'
		navigateButton.className = 'btn-navigate'
		navigateButton.setAttribute('aria-label', `Navigate to ${name}`)
		navigateButton.disabled = toiletLat === undefined || toiletLon === undefined

		buttonWrap.appendChild(navigateButton)
		buttonWrap.appendChild(closeButton)

		const routeStatus = document.createElement('p')
		routeStatus.className = 'route-status'
		routeStatus.setAttribute('role', 'status')

		popupEl.appendChild(title)
		popupEl.appendChild(details)
		popupEl.appendChild(buttonWrap)
		popupEl.appendChild(routeStatus)

		popupEl.setAttribute('role', 'dialog')
		popupEl.setAttribute('aria-live', 'polite')
		popupEl.setAttribute('aria-label', `Details for ${name}`)
		popupEl.tabIndex = -1

		if (centerMap) {
			map.getView().setCenter(coordinate)
			map.getView().setZoom(Math.max(map.getView().getZoom() ?? 14, 14))
		}
		popupOverlay.setPosition(coordinate)
		title.focus({ preventScroll: true })

		async function navigateToToilet () {
			if (toiletLat === undefined || toiletLon === undefined ||
				navigateButton.getAttribute('aria-disabled') === 'true') { return }
			const request = new AbortController()
			routeRequest = request
			navigateButton.setAttribute('aria-disabled', 'true')
			routeStatus.textContent = 'Finding your location…'

			try {
				const { latitude, longitude } = await getWalkingRouteOrigin()
				request.signal.throwIfAborted()

				const userPoint = new Point(fromLonLat([longitude, latitude]))
				userLocationSource.clear()
				userLocationSource.addFeature(new Feature(userPoint))
				routeStatus.textContent = 'Getting walking directions…'
				const { line, directions } = await drawRoute(latitude, longitude, toiletLat, toiletLon, request.signal)
				request.signal.throwIfAborted()

				routeSource.clear()
				routeSource.addFeature(new Feature(line))
				instructions.value = directions
				showNav.value = true
				popupOverlay.setPosition(undefined)
				popupEl.onkeydown = null
				await nextTick()
				request.signal.throwIfAborted()
				map.updateSize()
				map.getView().fit(line.getExtent(), { padding: [36, 36, 36, 36], maxZoom: 18 })
				navigationToggle.value?.focus()
			} catch (error) {
				if (request.signal.aborted) { return }
				routeStatus.textContent = error instanceof Error ? error.message : 'Could not get walking directions. Try again.'
			} finally {
				navigateButton.removeAttribute('aria-disabled')
			}
		}
		navigateButton.addEventListener('click', () => {
			navigateToToilet().catch((error: unknown) => { console.error('Could not start navigation:', error) })
		})
	}

	showSelectedOnMap = (feature) => { showToilet(feature, toiletSelect.value, true) }
	map.on('singleclick', (event) => {
		const [feature] = map.getFeaturesAtPixel(event.pixel, { layerFilter: (layer) => layer === toiletsLayer })
		if (feature instanceof Feature) {
			showToilet(feature, map.getTargetElement())
		} else {
			routeRequest?.abort()
			popupOverlay.setPosition(undefined)
		}
	})
})
</script>

<style>
.toilet-app {
	display: flex;
	flex-direction: column;
	height: 100vh;
	height: 100dvh;
}

.toilet-picker {
	align-self: center;
	box-sizing: border-box;
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: .5rem;
	width: min(34rem, 100%);
	padding: .5rem 1rem;
	background: white;
	color: #172333;
}

.toilet-picker label {
	grid-column: 1 / -1;
}

.toilet-picker select {
	min-width: 0;
}

.toilet-picker select, .toilet-picker button {
	width: 100%;
	min-height: 2.75rem;
	font: inherit;
}

.toilet-picker :focus-visible, .popup-actions :focus-visible {
	outline: 3px solid #005fcc;
	outline-offset: 2px;
}

.popup-actions button + button {
	margin-left: .5rem;
}

.load-error {
	margin: 0;
	padding: .5rem 1rem;
	background: white;
	color: #842029;
}

/* Top-Centered Header */
.app-header {
	background: #ADD8E6;
	padding: .5rem 1rem;
	text-align: center;
}

.app-header h1 {
	margin: 0;
	font-size: 24px;
	color: #003366;
}

@media (max-width: 768px) {
	.app-header h1 {
		font-size: 20px;
	}
}

/* Map Container */
.map-workspace {
	display: flex;
	flex: 1;
	min-height: 0;
	min-width: 0;
}

.map-container {
	flex: 1;
	min-height: 0;
	min-width: 0;
}

/* Popup */
.ol-popup {
	position: absolute;
	box-sizing: border-box;
	background: white;
	padding: 12px;
	border-radius: 8px;
	border: 1px solid #ccc;
	min-width: 180px;
	width: min(19rem, 86vw);
	font-size: 14px;
	box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
	z-index: 9999;
	overflow-wrap: anywhere;
}

.route-status {
	margin: .5rem 0 0;
}

.route-status:empty {
	margin: 0;
}

/* popup elements */
.popup-title {
	margin: 0 0 6px 0;
	font-size: 16px;
}
.popup-details p {
	margin: 4px 0;
}
.popup-actions {
	margin-top: 10px;
	text-align: right;
}

/* focus styles for accessibility */
.btn-navigate:focus,
.popup-title:focus,
#nav-panel:focus {
	outline: 3px solid #005fcc;
	outline-offset: 2px;
}

/* Navigation Panel */
.nav-panel {
	box-sizing: border-box;
	flex: 0 0 min(20rem, 38%);
	min-width: 0;
	min-height: 0;
	background: white;
	padding: .75rem;
	overflow: auto;
	border-inline-start: 1px solid #ccc;
	overflow-wrap: anywhere;
}

/* Toggle button for nav panel */
.toggle-nav {
	width: 100%;
	margin-bottom: 10px;
	min-height: 2.75rem;
	padding: .375rem .75rem;
	background: #005fcc;
	color: white;
	border: none;
	border-radius: 5px;
	cursor: pointer;
}

/* OpenLayers controls */
.ol-control button {
	width: 48px;
	height: 48px;
	font-size: 18px;
	padding: 0;
	margin: 4px;
	touch-action: manipulation;
	border-radius: 8px;
}

@media (max-width: 640px) and (orientation: portrait) {
	.map-workspace {
		flex-direction: column;
	}

	.nav-panel {
		flex: 0 1 auto;
		max-height: 40%;
		border-inline-start: 0;
		border-block-start: 1px solid #ccc;
	}
}
</style>
