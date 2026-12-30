import React, { useEffect, useState, useRef } from 'react'
// import { MapContainer } from 'react-leaflet/MapContainer'
import { MapContainer, TileLayer, GeoJSON } from 'react-leaflet'
import { Alert } from 'antd';
import bbox from 'geojson-bbox';

import { useMap } from 'react-leaflet/hooks'
import L from 'leaflet';
import MarkerCluster from 'leaflet.markercluster';
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow
});

L.Marker.prototype.options.icon = DefaultIcon;
// Keeps the samples away from the edge of the map, and from the zoom buttons in the top left corner
const PADDING = { paddingTopLeft: [65, 30], paddingBottomRight: [30, 30] };

var geojsonMarkerOptions = {
  radius: 4,
  fillColor: "#021691",
  color: "#021691",
  weight: 1,
  opacity: 1,
  fillOpacity: 1
};

/* import DrawTools from './DrawTools';
 */const css = {
  width: '100%',
  overflow: 'hidden',
  position: 'relative',
  marginBottom: '24px'
}



const MapContent = ({ geoJson, onFeatureClick, selectedSample, setError, geoJsonFilter }) => {
  const map = useMap()
  const geoJsonRef = useRef();
  const markerRef = useRef()
  const [lastSelected, setLastSelected] = useState(selectedSample)

  // Leaflet only notices when the window changes size, not when the map does
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map])

  const onEachFeature = (feature, layer) => {
    if (feature.properties) {
      layer.bindPopup(`Sample ${feature.properties.id}`)
    }
  
  
    if (typeof onFeatureClick === "function") {
      layer.on({
  
        click: () => {
          onFeatureClick(feature.properties.id)
        }
      });
  
    }
  }
  useEffect(() => {
    try {
      if (selectedSample && lastSelected !== selectedSample) {

        const layers = geoJsonRef.current.getLayers();
        const selectedLayer = layers.find(l => l?.feature?.properties?.id == selectedSample);
        const lastSelectedLayer = layers.find(l => l?.feature?.properties?.id == lastSelected);
        if(lastSelectedLayer){
          lastSelectedLayer.closePopup()
        }
          
        if (selectedLayer) {
          
           map.flyTo([selectedLayer?.feature?.geometry?.coordinates[1],selectedLayer?.feature?.geometry?.coordinates[0]], 14)
           selectedLayer.openPopup()
        }
        setLastSelected(selectedSample)
  
      }
    } catch (error) {
      console.log(error) 
    }

  }, [selectedSample, map])

  useEffect(() => {
    if (!geoJson) return;

    try {
      // Remove the previous cluster group from the map before rebuilding
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
      }

      const markers = L.markerClusterGroup();
      markerRef.current = markers;

      const geoJsonLayer = L.geoJson(geoJson, {
        ...(geoJsonFilter ? { filter: geoJsonFilter } : {}),
        onEachFeature,
        pointToLayer: (feature, latlng) => {
          return L.circleMarker(latlng, geojsonMarkerOptions)
        }
      });
      geoJsonRef.current = geoJsonLayer;

      markers.addLayer(geoJsonLayer);
      markers.on('mouseover', function (a) {
        a.layer.openPopup();
      });
      map.addLayer(markers);

      // Fit to the visible (possibly filtered) markers, unless a specific
      // sample is already selected (handled by the selectedSample effect).
      if (!selectedSample && markers.getLayers().length > 0) {
        map.fitBounds(markers.getBounds(), PADDING);
      }
    } catch (error) {
      console.log(error.message)
      setError(error.message)
    }

    if(geoJson?.metadata?.errors && geoJson?.metadata?.errors?.length > 0){
      setError(<><p>{`${geoJson?.metadata?.errors?.length} samples have invalid coordinates:`}</p><ul>{geoJson?.metadata?.errors.slice(0,3).map(e => <li>{`${e?.properties?.id} : [${e?.geometry?.coordinates?.[0]}, ${e?.geometry?.coordinates?.[1]}]`}</li>)}</ul></>)
    }

  }, [geoJson, geoJsonFilter])


  // return geoJson ?  <GeoJSON ref={geoJsonRef} key="whatever" data={geoJson} pointToLayer={pointToLayer}  onClick={console.log} onEachFeature={onEachFeature} /> : null;
  return <></>
}

const LeafletMap = ({ geoJson, onFeatureClick, selectedSample , geoJsonFilter, height = 400, spaceBelow = 50}) => {
  const [extent, setExtent] = useState([])
  const [error, setError] = useState(null)


useEffect(()=> {
  console.log(error)
}, [error])
  useEffect(() => {
    if (geoJson) {
      console.log(bbox(geoJson))
      setExtent(bbox(geoJson))
    }
  }, [geoJson])




  return  <>{error && <Alert type="error" message={error} style={{marginBottom: "10px"}} onClose={() => setError(null)} closable/>}
  <div style={{ minWidth: "300px", height: `${height + spaceBelow}px` }}>
                    

    {extent.length > 0 &&
      <MapContainer  style={{...css, height: `${height}px`}} center={[0, 0]} zoom={1} maxZoom={18} scrollWheelZoom={false} whenReady={e => {
        /* mapRef = e.target; */
        try {
          e.target.flyToBounds([
            [extent[1], extent[0]],
            [extent[3], extent[2]]

          ], PADDING);
        } catch (error) {
          console.log(error)
        }

      }}>
        <MapContent setError={setError} geoJson={geoJson} onFeatureClick={onFeatureClick} selectedSample={selectedSample} geoJsonFilter={geoJsonFilter}/>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />


      </MapContainer>}</div></>

}

export default LeafletMap;