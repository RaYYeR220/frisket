// Public facts the pages link to. One place, so they can be checked against the chain.

export const TEMPLATE_ID = "70b6ed6e648bfbbf3aa562341cef9693bec9c36493fa8cf1d9b1ec15e4a23415";
export const TEMPLATE_ADDRESS = `template_${TEMPLATE_ID}`;
export const TEMPLATE_URL = `https://explorer.tari.mw/template/${TEMPLATE_ID}`;

export const PUBLISH_TX = "87dba0401c39449f29bafd4c578e0844003bc9f33511fbdbcd21b028eaf501cc";
export const PUBLISH_TX_URL = `https://explorer.tari.mw/tx/${PUBLISH_TX}`;

export const CONTRACT_TESTS = 22;

export const GITHUB_URL = "https://github.com/RaYYeR220/frisket";

export const explorerTx = (id: string) => `https://explorer.tari.mw/tx/${encodeURIComponent(id)}`;
