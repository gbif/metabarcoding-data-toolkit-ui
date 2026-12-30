/** Text that can be put in HTML, such as the tooltips of Highcharts */
export const escapeHtml = (text) => `${text}`.replace(/&/g, "&amp;").replace(/</g, "&lt;");
