 import React, { useState, useEffect, useRef, useMemo } from "react";
import { Row, Col, Spin, Select, Typography, Empty, Flex, Segmented } from "antd";
import Highcharts, { setOptions } from "highcharts";
import HC_exporting from "highcharts/modules/exporting";
import HC_sunburst from "highcharts/modules/sunburst";
import HC_colorAxis from "highcharts/modules/coloraxis"
import HighchartsReact from "highcharts-react-official";
import withContext from "../Components/hoc/withContext";
import Help from "../Components/Help"
import config from "../config";
import { values } from "lodash";
import axios from "axios";
const {Text} = Typography
HC_exporting(Highcharts);
HC_colorAxis(Highcharts)

// A blank cell arrives as null, and Number(null) is 0, so it was coloured as a real 0. Null
// leaves the point in the colour axis' nullColor instead.
const toColorValue = value => {
  if (value === null || value === undefined || `${value}`.trim() === '') {
    return null
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

const getChartOptions = (data, type, onSampleClick) => {
  
       //  console.log(JSON.stringify(data))
  const colorValues = data.map(e => e.colorValue).filter(v => typeof v === 'number')
  let options = {
    colorAxis: {
      
        min: colorValues.length > 0 ? Math.min(...colorValues) : undefined, 
        max: colorValues.length > 0 ? Math.max(...colorValues) : undefined,
        },

      chart: {
        type: 'scatter',
        zoomType: 'xy',
        height: 500
      },
      title: {
          text: ""
        },
      
        subtitle: {
          text: 'Click to inspect a sample'
        },
       xAxis: {
        title: {
          text: 'Axis 1'
        }
      },
       yAxis: {
        title: {
          text: 'Axis 2'
        }
      }, 
       /* legend: {
        enabled: false
      },  */
        plotOptions: {
        scatter: {

          colorKey: 'colorValue',
          marker: {
            radius: 2.5,
            symbol: 'circle',
            states: {
              hover: {
                enabled: true,
                lineColor: 'rgb(100,100,100)'
              }
            }
          },
          states: {
            hover: {
              marker: {
                enabled: false
              }
            }
          }
        }
      },  
     
      series: [{
         // color: 'rgba(152,0,67,0.1)',
         type: 'scatter',
         colorKey: 'colorValue',

          name: "Sample",
         
          turboThreshold: 0,

        
          point: {
              events: {
                click: (e) => {
                  if(typeof onSampleClick === "function" && e?.point?.Sample){
                      onSampleClick(e?.point?.Sample)
                  } 
                  
                },
              },
            },
          tooltip: {
            followPointer: false,
            pointFormat: '{point.Sample}'
          },
          data: data,
        }]
    };
  // console.log(JSON.stringify(options))
    return options
  
};

const TaxonomyChart = ({loading, onSampleClick, selectedSample, sampleLabels, jaccard, brayCurtis, sampleHeaders, datasetKey}) => {
  const [error, setError] = useState(null);
  const [hoverPoint, setHoverPoint] = useState(null);
  const [indexType, setIndexType] = useState('jaccard');
  const [colorBy, setColorBy] = useState(null)
  const [colorByData, setColorByData] = useState(null)
  // const options = useMemo(() => !(sparseMatrix && sampleLabels) ? null : getChartOptions(getDataForDissimilarityPlot(sparseMatrix, indexType, sampleLabels) ,indexType, onSampleClick), [sparseMatrix, indexType, sampleLabels]);
  const jaccardOptions = useMemo(() => !(jaccard && sampleLabels) ? null : getChartOptions(jaccard.map((e,i) => colorByData ? {...e, colorValue: toColorValue(colorByData?.[i])} : e), "jaccard" , onSampleClick), [jaccard, sampleLabels, colorByData]);
  const brayCurtisOptions = useMemo(() => !(brayCurtis && sampleLabels) ? null : getChartOptions(brayCurtis.map((e,i) => colorByData ? {...e, colorValue: toColorValue(colorByData?.[i])} : e), "bray-curtis" , onSampleClick), [brayCurtis, sampleLabels, colorByData]);

   // Highcharts keeps the old colorValue of a point when an update leaves it out, so a new chart is
   // needed to remove the colors
   const chartKey = colorByData ? 'colored' : 'plain'
   const chartRef = useRef()
   useEffect(() => {
    if(!!colorBy){
      getSampleMetadataColumn(colorBy)
    } else {
      setColorByData(null)
    }
  }, [colorBy])

  useEffect(()=>{
    const chart = chartRef.current?.chart;
    
    if(selectedSample && chart){
        if(hoverPoint?.series){ // gone when its chart was replaced
            hoverPoint.setState()
        }

        const point = chart.series[0]?.data.find(d => d?.Sample === selectedSample);
        if(point){
            point.setState('hover');
            setHoverPoint(point)
            chart.tooltip.refresh(point);

        }
    }
  }, [selectedSample])

 const getSampleMetadataColumn = async (column) => {
    try {
      
      const data = await axios.get(`${config.backend}/dataset/${datasetKey}/data/sample/metadata/${encodeURIComponent(column)}`);

      setColorByData(data?.data)
    } catch (error) {
      console.log(error)
    }

 }

      // The ordination plots are skipped for large datasets, so the matrices never arrive.
      // The caller can only report whether it is still waiting; deciding "absent" has to
      // happen here, where the data itself is in hand.
      if (!loading && !(jaccard && brayCurtis && sampleLabels)) {
        return (
          <Empty
            style={{ padding: "48px" }}
            description="The ordination plots were not generated for this dataset"
          />
        );
      }

      return loading  ? (
        <Row style={{ padding: "48px" }}>
          <Col flex="auto"></Col>
          <Col>
            <Spin size="large" />
          </Col>
          <Col flex="auto"></Col>
        </Row>
      ) : (
        <>
        <Flex wrap="wrap" align="center" justify="space-between" gap="8px 16px">
          <Flex align="center" gap={8} style={{ flex: "1 1 200px", maxWidth: 400 }}>
            <span style={{ whiteSpace: "nowrap" }}>Color by:</span>
            <Select
              allowClear
              value={colorBy}
              onChange={setColorBy}
              style={{ flex: 1, minWidth: 0 }}
              options={(sampleHeaders || []).map(h => ({value: h, label: h}))}
            />
          </Flex>
          <Flex align="center" gap={8}>
            <Segmented
              value={indexType}
              onChange={setIndexType}
              options={[{ value: "jaccard", label: "Jaccard" }, { value: "bray-curtis", label: "Bray-Curtis" }]}
            />
            {/* Without a width of its own, the popover flickers when there is little room to the right */}
            <Help title="Distance metric" content={<ul style={{ boxSizing: "border-box", width: "min(400px, calc(100vw - 48px))" }}>
              <li>The <a href="https://en.wikipedia.org/wiki/Jaccard_index" target="_blank">Jaccard index</a> is purely presence/absence based and does not take abundance into account.</li>
              <li><a href="https://en.wikipedia.org/wiki/Bray%E2%80%93Curtis_dissimilarity" target="_blank">Bray-Curtis dissimilarity</a> integrates information about species abundance. This plot is based on relative abundances. To adjust influence of high numbers, the fourth root of each value is used: <Text code>(readCount / totalReadCountInSample * 100) ^0.25</Text></li>
            </ul>}/>
          </Flex>
        </Flex>
       {indexType === "jaccard" && <HighchartsReact key={chartKey} ref={chartRef} highcharts={Highcharts} options={jaccardOptions} />} 
       {indexType === "bray-curtis" && <HighchartsReact key={chartKey} ref={chartRef} highcharts={Highcharts} options={brayCurtisOptions} />} 
{/*         <HighchartsReact ref={chartRef} highcharts={Highcharts} options={brayCurtisOptions} />
 */}        </>
      );
}

const mapContextToProps = ({ dataset, rank }) => ({
    dataset,
    rank,
  });
  
  export default withContext(mapContextToProps)(TaxonomyChart);