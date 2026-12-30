import React, { useState, useEffect, useMemo, useRef } from "react";
import { Row, Col, Spin, Select, Checkbox, Typography, Empty } from "antd";
import axios from "axios";
import Highcharts from "highcharts";
import config from "../config";

import HC_exporting from "highcharts/modules/exporting";
import HighchartsReact from "highcharts-react-official";
import _ from 'lodash'
import withContext from "../Components/hoc/withContext";

const { Text } = Typography;
HC_exporting(Highcharts);

const configOptions = [
    { byAbundance: true, stacking: 'percent', label: 'Relative read abundance' },
    { byAbundance: true, stacking: 'normal', label: 'Absolute read abundance' },
    { byAbundance: false, stacking: 'percent', label: 'Relative OTU/ASV abundance' },
    { byAbundance: false, stacking: 'normal', label: 'Absolute OTU/ASV abundance' }];

const OTHER_TAXA = 'Other taxa';
// The key for OTUs without a value at a rank, in the data given to the chart
export const NOT_CLASSIFIED = 'Not classified';
// There are only 10 colors, for the top 10 taxa
const GREYS = { [OTHER_TAXA]: '#bfbfbf', [NOT_CLASSIFIED]: '#e6e6e6' };

// Kingdom is deliberately absent: it is offered by neither the review nor the dashboard view
const DEFAULT_RANKS = ['phylum', 'class', 'order', 'family', 'genus'];

const TaxonomyBarplot = ({ dataset, onSampleClick, selectedSample, taxonomyDataMap, taxonomyBySampleDataMap, taxonomyLoading: loading, ranks, unavailableMessage }) => {
    // A dataset determined only to family and genus has no data for the higher ranks, so the
    // caller may restrict the selector to what it actually holds. Defaults to the full list,
    // which is what the review page passes.
    const rankOptions = (ranks?.length ? DEFAULT_RANKS.filter(r => ranks.includes(r)) : DEFAULT_RANKS);
    const [data, setData] = useState(null)
    const [options, setOptions] = useState(null)
  //  const [loading, setLoading] = useState(false)
    const [rank, setRank] = useState(rankOptions.includes('class') ? 'class' : rankOptions[rankOptions.length - 1])
    const [chartConfig, setChartConfig] = useState(configOptions[0])
    const [hoverPoint, setHoverPoint] = useState(null);
    const chartRef = useRef()

    useEffect(() => {
        if (dataset?.id && taxonomyDataMap && taxonomyBySampleDataMap) {
            initChart()
        }
    }, [dataset?.id, taxonomyDataMap, taxonomyBySampleDataMap])

    useEffect(() => {
        if (taxonomyDataMap && taxonomyBySampleDataMap) {
            initChart(rank)
        }
    }, [rank, chartConfig.byAbundance, chartConfig.stacking, taxonomyDataMap, taxonomyBySampleDataMap])


    useEffect(() => {
        const chart = chartRef.current?.chart;

        if (selectedSample && chart) {
            if (hoverPoint) {
                hoverPoint.setState()
            }

            const point = chart.series[0]?.data.find(d => d?.category === selectedSample);
            if (point) {
                point.setState('hover');
                setHoverPoint(point)
                chart.tooltip.refresh(point);

            }
        }
    }, [selectedSample])


    const rankOptionsKey = rankOptions.join(',');
    useEffect(() => {
        if (!rankOptions.includes(rank)) {
            setRank(rankOptions.includes('class') ? 'class' : rankOptions[rankOptions.length - 1])
        }
    }, [rankOptionsKey]) // eslint-disable-line react-hooks/exhaustive-deps

    const getChartData = (rank,  byAbundance) => {
        try {
            const dataMap = taxonomyDataMap[rank]
            if (!dataMap) return { series: [], categories: [] };
           
            const sortedData = Object.keys(dataMap).filter(key => key !== NOT_CLASSIFIED).map(key => {
               return { name: key, value: byAbundance ? dataMap[key].readCount :  dataMap[key].value}
            }).sort((a, b) => b.value - a.value);
            const topTaxa = sortedData.slice(0, 10).map(e => e.name);
            const notOther = new Set([...topTaxa, NOT_CLASSIFIED]);
            const categories = Object.keys(taxonomyBySampleDataMap);
            const taxa = [
                ...topTaxa,
                ...(sortedData.length > topTaxa.length ? [OTHER_TAXA] : []),
                ...(dataMap[NOT_CLASSIFIED] ? [NOT_CLASSIFIED] : [])
            ];
            const { colors } = Highcharts.getOptions();
            const series = taxa.map((taxon, i) => ({
                name: taxon,
                // Always set, as Highcharts keeps the old color when it is left out
                color: GREYS[taxon] || colors[i % colors.length],
                data: categories.map(sampleID => {
                    const sample = taxonomyBySampleDataMap[sampleID][rank];
                    return taxon !== OTHER_TAXA ? 
                    ((byAbundance ? sample?.[taxon]?.readCount : sample?.[taxon]?.value )|| 0) 
                    : Object.keys(sample).reduce((acc, cur) => (notOther.has(cur) ? acc : acc + (byAbundance ? sample[cur].readCount : sample[cur].value)), 0)
                }),
                point: {
                    events: {
                        click: (e) => {
                            console.log(e)
                            if (typeof onSampleClick === "function" && e?.point?.category) {
                                onSampleClick(e?.point?.category)
                            }

                        },
                    },
                }
            }))

            return {
                series,
                categories
            }
        } catch (error) {
            console.log(error)
        }


    }

    const initChart = ( rank = "class") => {
       // console.log("INIT")
        const { byAbundance, stacking } = chartConfig;
        const { series, categories } = getChartData( rank, byAbundance);
        const options = {
            chart: {
                type: 'column',
                zoomType: 'x',
                height: 500

            },
            title: {
                text: '',
                align: 'center'
            },
            subtitle: {
                text: 'Click to inspect a sample'
              },
            xAxis: {
                categories
            },
            yAxis: {
                min: 0,
                title: {
                    text: byAbundance ? 'Read count' : 'ASV count'
                },
                stackLabels: {
                    enabled: false
                }
            },

            legend: {
                layout: 'vertical',
                align: 'right',
                verticalAlign: 'middle',
                itemMarginTop: 4,
                itemMarginBottom: 0,
                itemStyle: {
                    "width": 80,
                    "fontSize": "8px",
                    "textOverflow": "ellipsis"
                }
            },
            tooltip: {
                headerFormat: '<b>{point.x}</b><br/>',
                pointFormat: '{series.name}: {point.y}<br/>Total: {point.stackTotal}'
            },
            plotOptions: {
                column: {
                    stacking: stacking,
                    borderWidth: 0,
                    dataLabels: {
                        enabled: false
                    }
                }
            },
            series
        }

        setOptions(options)

    }

    // The chart is only built once the data map arrives, so !options on its own cannot tell
    // "still building" from "the data was refused". /data/taxonomy answers 413 for datasets
    // over the cardinality limit, and without this the spinner ran forever.
    const hasData = !!taxonomyDataMap && Object.keys(taxonomyDataMap).length > 0;

    if (!loading && !hasData) {
        return (
            <Empty
                style={{ padding: "48px" }}
                description={unavailableMessage || "The taxonomy chart is not available for this dataset"}
            />
        );
    }

    return loading || !options ? (
        <Row style={{ padding: "48px" }}>
            <Col flex="auto"></Col>
            <Col>
                <Spin size="large" />
            </Col>
            <Col flex="auto"></Col>
        </Row>
    ) : (
        <>
            <Row>
            <Col >
                    <Select style={{ marginLeft: '8px', width: "250px" }}  value={chartConfig} onChange={val => {
                        const option = configOptions.find(o => o.label === val)
                        if (option) {
                            setChartConfig(option)
                        }
                    }

                    }>
                        {configOptions.map(o => <Select.Option value={o.label} key={o.label}>
                            {o.label}
                        </Select.Option>)}


                    </Select>
                </Col>
                <Col flex="auto"></Col>

                <Col>
                    <Text>Taxon rank:</Text>
                    <Select style={{ marginLeft: '8px', width: "100px" }}   value={rank} onChange={setRank}>
                        {rankOptions.map(r => <Select.Option value={r} key={r}>{r}</Select.Option>)}

                    </Select>
                </Col>
                
                
            </Row>
            <Row>
                <Col span={24}>
                    <HighchartsReact ref={chartRef} highcharts={Highcharts} options={options} />
                </Col>
            </Row></>
    );


}

const mapContextToProps = ({ dataset, rank }) => ({
    dataset,
    rank,
});

export default withContext(mapContextToProps)(TaxonomyBarplot);
