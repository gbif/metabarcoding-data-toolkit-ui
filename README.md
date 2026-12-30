# GBIF Metabarcoding Data Toolkit

The Metabarcoding Data Toolkit (MDT) is a web application for publishing DNA metabarcoding (eDNA) datasets to [GBIF](https://www.gbif.org/), the Global Biodiversity Information Facility. It is made for researchers and others who have an OTU/ASV table and want to share their data, without having to know the biodiversity data standards or write any code.

You upload the tables you already have, and the MDT guides you through the rest:

1. **Upload** an OTU/ASV table with its samples, taxonomy and sequences, as Excel, text (TSV/CSV) and fasta files, BIOM 2.1 or [FAIRe](https://fair-edna.github.io/) templates.
2. **Map** your column names to standard terms. Names that are already standard are recognised.
3. **Process** the data. The MDT checks that the tables fit together and, for common marker genes, can assign taxonomy to your sequences.
4. **Review** your samples on a map and in charts of taxonomic composition, diversity and similarity.
5. **Describe** the dataset: who made it, how, and why.
6. **Export and publish** to GBIF.org, where the dataset gets a DOI and can be found, used and cited.

Each dataset also gets its own public page, where others can explore it and download it as a [Darwin Core Archive](https://dwc.tdwg.org/text/), a Darwin Core Data Package or [BIOM](https://biom-format.org/) files.

The MDT is run as a number of installations for countries, regions and themes. Some publish directly to GBIF.org, others only prepare the files for publishing. To try it out, use the test installation below.

This repository holds the user interface. The data processing and the API are in [metabarcoding-data-toolkit-backend](https://github.com/gbif/metabarcoding-data-toolkit-backend).

## Installations and Guide
* [MDT user guide](https://doi.org/10.35035/doc-wkpc-m352)
* [GBIF test installation](https://mdt.gbif-test.org/)
* [More installations](https://doi.org/10.35035/doc-wkpc-m352#mdt_installations)

# Technical details

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.
The page will reload when you make changes.\
You may also see any lint errors in the console.\
In development mode, the backend service is configured in the `.env` file through the `REACT_APP_API_URL` variable.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.
To configure the the associated backend installation, set the environment variable `REACT_APP_API_URL`.

Example:
`REACT_APP_API_URL=http://localhost:9001 npm run build`

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)

### Funding
The development of this tool has received funding from the European Union's Horizon Europe research and innovation programme under grant agreement No 101057437 (BioDT project, https://doi.org/10.3030/101057437)

<img src="https://github.com/gbif/metabarcoding-data-toolkit-ui/blob/master/public/images/EN_Co-fundedbytheEU_RGB_POS.png" width="240">
