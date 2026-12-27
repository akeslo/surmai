/** The address of a feed, as a page to fetch and as a link that calendar apps open. */
export const feedAddresses = (path: string, server: string) => {
  const url = new URL(path, server).toString();
  return { url, subscribe: url.replace(/^https?:/, 'webcal:') };
};
