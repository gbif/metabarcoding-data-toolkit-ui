import React, { useEffect, useState, useRef } from "react";
import axios from "axios";
import Layout from "../Layout/Layout";
import PageContent from "../Layout/PageContent";
import { Table, Typography, Card, Result, Button, Popconfirm, Input, Space} from "antd";
import { Link, useNavigate } from "react-router-dom";
import { axiosWithAuth } from "../Auth/userApi";
import { LuExternalLink } from "react-icons/lu";
import { DeleteOutlined, SearchOutlined } from '@ant-design/icons';
import {dateFormatter, numberFormatter} from '../Util/formatters'
import AdminTabs from "./AdminTabs"
import _ from "lodash";
import withContext from "../Components/hoc/withContext";
import Highlighter from 'react-highlight-words';


import config from "../config";
const { Title, Text, Paragraph } = Typography;
const { Meta } = Card;

const GBIF_UAT = "https://www.gbif-test.org";
const GBIF_PROD = `https://www.gbif${config.env !== "prod" ? "-test" : ""}.org`;

const getOccurrencesUrl = ({ gbif_prod_key, gbif_uat_key }) => {
  if (gbif_prod_key) {
    return `${GBIF_PROD}/occurrence/search?datasetKey=${gbif_prod_key}`;
  }
  return gbif_uat_key ? `${GBIF_UAT}/occurrence/search?datasetKey=${gbif_uat_key}` : null;
};

function Admin({user, setLoginFormVisible}) {
  const [datasets, setDatasets] = useState([]);
  const [userFilter, setUserFilter] = useState([])
  const [loading, setLoading] = useState(false)
  const [deleteInProgress, setDeleteInProgress] = useState(false)
   const [searchText, setSearchText] = useState('');
  const [searchedColumn, setSearchedColumn] = useState('');
  const searchInput = useRef(null);
  const handleSearch = (selectedKeys, confirm, dataIndex) => {
    confirm();
    setSearchText(selectedKeys[0]);
    setSearchedColumn(dataIndex);
  };
  const handleReset = clearFilters => {
    clearFilters();
    setSearchText('');
  };
  const getColumnSearchProps = dataIndex => ({
    filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters, close }) => (
      <div style={{ padding: 8 }} onKeyDown={e => e.stopPropagation()}>
        <Input
          ref={searchInput}
          placeholder={`Search ${dataIndex}`}
          value={selectedKeys[0]}
          onChange={e => setSelectedKeys(e.target.value ? [e.target.value] : [])}
          onPressEnter={() => handleSearch(selectedKeys, confirm, dataIndex)}
          style={{ marginBottom: 8, display: 'block' }}
        />
        <Space>
          <Button
            type="primary"
            onClick={() => handleSearch(selectedKeys, confirm, dataIndex)}
            icon={<SearchOutlined />}
            size="small"
            style={{ width: 90 }}
          >
            Search
          </Button>
          <Button
            onClick={() => clearFilters && handleReset(clearFilters)}
            size="small"
            style={{ width: 90 }}
          >
            Reset
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => {
              confirm({ closeDropdown: false });
              setSearchText(selectedKeys[0]);
              setSearchedColumn(dataIndex);
            }}
          >
            Filter
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => {
              close();
            }}
          >
            close
          </Button>
        </Space>
      </div>
    ),
    filterIcon: filtered => <SearchOutlined style={{ color: filtered ? '#1677ff' : undefined }} />,
    onFilter: (value, record) =>
      (record[dataIndex] ?? '').toString().toLowerCase().includes(value.toLowerCase()),
    filterDropdownProps: {
      onOpenChange(open) {
        if (open) {
          setTimeout(() => {
            var _a;
            return (_a = searchInput.current) === null || _a === void 0 ? void 0 : _a.select();
          }, 100);
        }
      },
    },
  });
  const navigate = useNavigate()

  useEffect(() => {
    getDatasets()
  }, []);

  const getDatasets = async () => {

    try {
        setLoading(true)
        const res = await axiosWithAuth.get(`${config.backend}/datasets`)

        setDatasets(res?.data/* .sort((a,b) => (a.created < b.created) ? 1 : ((b.created < a.created) ? -1 : 0)) */)
        setLoading(false)
       const grouped = _.groupBy(res?.data, 'user_name')
       setUserFilter(Object.keys(grouped).map(usr => ({text: `${usr} (${grouped[usr].length})`, value: usr})))
    } catch (error) {
      setLoading(false)
    }

  }

  const deleteDataset = async (id) => {
    try {
        setDeleteInProgress(true)
        await axiosWithAuth.delete(`${config.backend}/dataset/${id}`);
        setDeleteInProgress(false)
        const datasetToDelete = datasets.find(d => d.dataset_id === id)
        datasetToDelete.deleted = new Date().toISOString()
        setDatasets([...datasets])
    } catch (error) {
        setDeleteInProgress(false)
        console.log(error)
    }
}

  return (
    <Layout>
      
      <PageContent >
      {user?.isAdmin && <>  <AdminTabs />
{/*         <Title level={4}> All datasets in the tool </Title>
 */}
        <Table 
        size="small"
        scroll={{ x: true }}
        loading={loading}
        dataSource={datasets}
        rowKey="dataset_id"
        rowClassName={(record => !!record?.deleted ? 'deleted-record-row' : '')} 
        columns={[
            {
                title: "Title",
                dataIndex: "title",
                key: "title",
                sorter: (a,b) => (a.title < b.title) ? 1 : ((b.title < a.title) ? -1 : 0),
                ...getColumnSearchProps('title'),
                render: (text, record) => <Paragraph ellipsis={{ rows: 2, tooltip: text }} style={{ minWidth: 180, marginBottom: 0 }}>
                  <Link to={`/dataset/${record.dataset_id}/upload`}>
                    {!text && <LuExternalLink />}
                    {text && (searchedColumn === 'title' ? <Highlighter
                      highlightStyle={{ backgroundColor: '#ffc069', padding: 0 }}
                      searchWords={[searchText]}
                      autoEscape
                      textToHighlight={text.toString()}
                    /> : text)}
                  </Link>
                </Paragraph>,
            },
            {
              title: "",
              dataIndex: "",
              key: "publish",
              render: (text, record) => <>{!!record.dwc_generated && !!record?.occurrence_count && <Button type="primary" size="small" onClick={() => navigate(`/dataset/${record.dataset_id}/publish`)} >Publishing</Button> }</>,
          },
            {
              title: "",
              dataIndex: "log",
              key: "log",
              render: (text, record) => <><a href={`${config.backend}/dataset/${record.dataset_id}/log.txt`} target="_blank" rel="noreferrer">Log</a>{record?.validation_id && <> | <a href={`https://tools.gbif.org/tools/data-validator/${record.validation_id}`} target="_blank" rel="noreferrer">Validation report</a></> }</>,
          },
            {
                title: "Created",
                dataIndex: "created",
                key: "created",
               // defaultSortOrder: 'ascend',
                sorter: (a,b) => (a.created < b.created) ? 1 : ((b.created < a.created) ? -1 : 0),
                render: (text, record) => dateFormatter.format(new Date(record.created))

            },
            {
                title: "User",
                dataIndex: "user_name",
                key: "user_name",
                filters: userFilter,
                // Deployments with many users get an unusable list of checkboxes without this.
                // Matching on value rather than the default (text) so the dataset count in the
                // label - "someone (12)" - is not searchable as if it were part of the name.
                filterSearch: (input, record) => `${record.value}`.toLowerCase().includes(input.toLowerCase()),
                onFilter: (value, record) => record.user_name === value,

            },
            {
                title: "Samples",
                dataIndex: "sample_count",
                key: "sample_count",
                sorter: (a,b) => (a.sample_count < b.sample_count) ? 1 : ((b.sample_count < a.sample_count) ? -1 : 0),

                render: (text, record) => (record.taxon_count > 0 && record.sample_count > 0) ? <Button style={{padding: 0}} type="link" onClick={()=> navigate(`/dataset/${record.dataset_id}`)}>{numberFormatter.format(record?.sample_count)}</Button> : numberFormatter.format(record?.sample_count)
            },
            {
                title: "Taxa",
                dataIndex: "taxon_count",
                key: "taxon_count",
                sorter: (a,b) => (a.taxon_count < b.taxon_count) ? 1 : ((b.taxon_count < a.taxon_count) ? -1 : 0),

                render: (text, record) => (record.taxon_count > 0 && record.sample_count > 0) ? <Button style={{padding: 0}} type="link" onClick={()=> navigate(`/dataset/${record.dataset_id}`)}>{numberFormatter.format(record?.taxon_count)}</Button> : numberFormatter.format(record?.taxon_count)

            },
            {
                title: "Occurrences",
                dataIndex: "occurrence_count",
                key: "occurrence_count",
                sorter: (a,b) => (a.occurrence_count < b.occurrence_count) ? 1 : ((b.occurrence_count < a.occurrence_count) ? -1 : 0),

                render: (text, record) => {
                  const url = record.occurrence_count > 0 && getOccurrencesUrl(record);
                  const count = numberFormatter.format(record.occurrence_count);
                  return url ? <a href={url} target="_blank" rel="noreferrer">{count}</a> : count;
                }

            },
            {
                title: "GBIF TEST",
                dataIndex: "gbif_uat_key",
                key: "gbif_uat_key",
                filters: [
                    {text: "Published", value: true},
                    {text: "Not published", value: false},
                ],
                onFilter: (value, record) => value ? !!record.gbif_uat_key : !record.gbif_uat_key,
                render: (text, record) => !!text ? <Button type="link" href={`${GBIF_UAT}/dataset/${text}`} target="_blank" rel="noreferrer" ><LuExternalLink /></Button> : ""

            },
            {
              title: "GBIF",
              dataIndex: "gbif_prod_key",
              key: "gbif_prod_key",
              filters: [
                  {text: "Published", value: true},
                  {text: "Not published", value: false},
              ],
              onFilter: (value, record) => value ? !!record.gbif_prod_key : !record.gbif_prod_key,
              render: (text, record) => !!text ? <Button type="link" href={`${GBIF_PROD}/dataset/${text}`} target="_blank" rel="noreferrer" ><LuExternalLink /></Button> : ""

          },
            {
              title: "Deleted",
              dataIndex: "deleted",
              key: "deleted",
              filters: [
                {text: "Include deleted", value: true},
            ],
            defaultFilteredValue: [false],
            onFilter: (value, record) => value ? true : !record?.deleted,


              sorter: (a,b) => (a.deleted < b.deleted) ? 1 : ((b?.deleted < a?.deleted) ? -1 : 0),
              render: (text, record) => !!record.deleted ? <Text type="danger">{dateFormatter.format(new Date(record.deleted))}</Text> : <Popconfirm 
              onConfirm={() => deleteDataset(record.dataset_id)}
              description={`Delete dataset: ${record?.metadata?.title || record?.title || record.id}`}>
              <Button loading={deleteInProgress} danger disabled={!!record?.gbif_prod_key} type="link" size="small" ><DeleteOutlined /></Button>
          </Popconfirm>

          }
        ]}
        /></>}
        { !user?.isAdmin && <Result
    status="403"
    title=""
    subTitle="You don´t have access to this page"
    extra={!!user ? null : <Button type="primary" onClick={() => setLoginFormVisible(true)}>Login</Button>}
  />}
      </PageContent>
    </Layout>
  );
}

const mapContextToProps = ({ user, setLoginFormVisible }) => ({
  user,
  setLoginFormVisible
});
export default withContext(mapContextToProps)(Admin);



