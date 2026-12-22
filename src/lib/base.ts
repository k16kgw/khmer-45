/** 配備先のパス。ルートでもサブパスでも、開いているページから求める。 */
export const baseUrl = () => new URL('./', location.href.split('#')[0]);
export const basePath = () => baseUrl().pathname;
export const audioUrl = (file: string) => new URL(`audio/${file}`, baseUrl()).href;
export const cachePrefix = () => `khmer-45:${basePath()}:`;
export const audioCacheName = () => `${cachePrefix()}audio`;
