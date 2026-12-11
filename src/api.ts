/**
 * Copyright (c) 2023 frostime. All rights reserved.
 * https://github.com/frostime/sy-plugin-template-vite
 *
 * See API Document in [API.md](https://github.com/siyuan-note/siyuan/blob/master/API.md)
 * API 文档见 [API_zh_CN.md](https://github.com/siyuan-note/siyuan/blob/master/API_zh_CN.md)
 */

import { fetchSyncPost, IWebSocketData } from "siyuan";

async function request(url: string, data: any) {
  let response: IWebSocketData = await fetchSyncPost(url, data);
  let res = response.code === 0 ? response.data : null;
  return res;
}

async function checkedRequest(url: string, data: any) {
  const response: IWebSocketData = await fetchSyncPost(url, data);
  if (response.code !== 0) throw new Error(response.msg || `SiYuan API failed (${response.code}): ${url}`);
  return response.data;
}

// **************************************** Riff (Flashcards) ****************************************

export const DEFAULT_RIFF_DECK_ID = "20230218211946-2kw8jgx";

export async function addRiffCards(blockIDs: BlockId[], deckID: string = DEFAULT_RIFF_DECK_ID) {
  return checkedRequest("/api/riff/addRiffCards", { deckID, blockIDs });
}

export async function getRiffDecks(): Promise<Array<{ id: string; name: string; size?: number }>> {
  const data = await request("/api/riff/getRiffDecks", {});
  return Array.isArray(data) ? data : [];
}

export async function createRiffDeck(name: string): Promise<{ id: string; name: string } | null> {
  return request("/api/riff/createRiffDeck", { name });
}

// **************************************** Noteboook ****************************************

export async function lsNotebooks(): Promise<IReslsNotebooks> {
  let url = "/api/notebook/lsNotebooks";
  return request(url, "");
}

export async function openNotebook(notebook: NotebookId) {
  let url = "/api/notebook/openNotebook";
  return request(url, { notebook: notebook });
}

export async function closeNotebook(notebook: NotebookId) {
  let url = "/api/notebook/closeNotebook";
  return request(url, { notebook: notebook });
}

export async function renameNotebook(notebook: NotebookId, name: string) {
  let url = "/api/notebook/renameNotebook";
  return request(url, { notebook: notebook, name: name });
}

export async function createNotebook(name: string): Promise<Notebook> {
  let url = "/api/notebook/createNotebook";
  return request(url, { name: name });
}

export async function removeNotebook(notebook: NotebookId) {
  let url = "/api/notebook/removeNotebook";
  return request(url, { notebook: notebook });
}

export async function getNotebookConf(
  notebook: NotebookId
): Promise<IResGetNotebookConf> {
  let data = { notebook: notebook };
  let url = "/api/notebook/getNotebookConf";
  return request(url, data);
}

export async function setNotebookConf(
  notebook: NotebookId,
  conf: NotebookConf
): Promise<NotebookConf> {
  let data = { notebook: notebook, conf: conf };
  let url = "/api/notebook/setNotebookConf";
  return request(url, data);
}

// **************************************** File Tree ****************************************
export async function createDoc(
  notebook: NotebookId,
  path: string,
  title: string,
  md?: string
): Promise<{ id: DocumentId }> {
  let data = {
    notebook: notebook,
    path: path,
    title: title,
    md: md || ""
  };
  let url = "/api/filetree/createDoc";
  return request(url, data);
}

export async function createDocWithMd(
  notebook: NotebookId,
  path: string,
  markdown: string
): Promise<DocumentId> {
  return request("/api/filetree/createDocWithMd", { notebook, path, markdown });
}

export async function renameDoc(
  notebook: NotebookId,
  path: string,
  title: string
): Promise<DocumentId> {
  let data = {
    doc: notebook,
    path: path,
    title: title,
  };
  let url = "/api/filetree/renameDoc";
  return request(url, data);
}

export async function removeDoc(notebook: NotebookId, path: string) {
  let data = {
    notebook: notebook,
    path: path,
  };
  let url = "/api/filetree/removeDoc";
  return request(url, data);
}

export async function moveDocs(
  fromPaths: string[],
  toNotebook: NotebookId,
  toPath: string
) {
  let data = {
    fromPaths: fromPaths,
    toNotebook: toNotebook,
    toPath: toPath,
  };
  let url = "/api/filetree/moveDocs";
  return request(url, data);
}

export async function getHPathByPath(
  notebook: NotebookId,
  path: string
): Promise<string> {
  let data = {
    notebook: notebook,
    path: path,
  };
  let url = "/api/filetree/getHPathByPath";
  return request(url, data);
}

export async function getHPathByID(id: BlockId): Promise<string> {
  let data = {
    id: id,
  };
  let url = "/api/filetree/getHPathByID";
  return request(url, data);
}

export async function getPathByID(
  id: BlockId,
  notebook?: NotebookId
): Promise<{ path: string; notebook: NotebookId }> {
  let data = notebook ? { id: id, notebook: notebook } : { id: id };
  let url = "/api/filetree/getPathByID";
  return request(url, data);
}

export async function getIDsByHPath(
  notebook: NotebookId,
  path: string
): Promise<BlockId[]> {
  let data = {
    notebook: notebook,
    path: path,
  };
  let url = "/api/filetree/getIDsByHPath";
  return request(url, data);
}

// **************************************** Asset Files ****************************************

export async function upload(
  assetsDirPath: string,
  files: any[]
): Promise<IResUpload> {
  let form = new FormData();
  form.append("assetsDirPath", assetsDirPath);
  for (let file of files) {
    form.append("file[]", file);
  }
  let url = "/api/asset/upload";
  return request(url, form);
}

// **************************************** Block ****************************************
type DataType = "markdown" | "dom";
export async function insertBlock(
  dataType: DataType,
  data: string,
  nextID?: BlockId,
  previousID?: BlockId,
  parentID?: BlockId
): Promise<IResdoOperations[]> {
  let payload = {
    dataType: dataType,
    data: data,
    nextID: nextID,
    previousID: previousID,
    parentID: parentID,
  };
  let url = "/api/block/insertBlock";
  return request(url, payload);
}

export async function prependBlock(
  dataType: DataType,
  data: string,
  parentID: BlockId | DocumentId
): Promise<IResdoOperations[]> {
  let payload = {
    dataType: dataType,
    data: data,
    parentID: parentID,
  };
  let url = "/api/block/prependBlock";
  return request(url, payload);
}

export async function appendBlock(
  dataType: DataType,
  data: string,
  parentID: BlockId | DocumentId
): Promise<IResdoOperations[]> {
  let payload = {
    dataType: dataType,
    data: data,
    parentID: parentID,
  };
  let url = "/api/block/appendBlock";
  const response: IWebSocketData = await fetchSyncPost(url, payload).catch((e: any) => ({ code: -1, msg: String(e?.message || e), data: null }));
  if (response.code !== 0) {
    // 只留状态码：调用方靠 410 判断插件生命周期已结束，重试没有意义。
    (window as any).__sireader_lastAppendError = { code: response.code };
  }
  return response.code === 0 ? response.data : null;
}

export async function updateBlock(
  dataType: DataType,
  data: string,
  id: BlockId
): Promise<IResdoOperations[]> {
  let payload = {
    dataType: dataType,
    data: data,
    id: id,
  };
  let url = "/api/block/updateBlock";
  return request(url, payload);
}

export async function deleteBlock(id: BlockId): Promise<IResdoOperations[]> {
  let data = {
    id: id,
  };
  let url = "/api/block/deleteBlock";
  return request(url, data);
}

export async function moveBlock(
  id: BlockId,
  previousID?: PreviousID,
  parentID?: ParentID
): Promise<IResdoOperations[]> {
  let data = {
    id: id,
    previousID: previousID,
    parentID: parentID,
  };
  let url = "/api/block/moveBlock";
  return request(url, data);
}

export async function getBlockKramdown(
  id: BlockId
): Promise<IResGetBlockKramdown> {
  let data = {
    id: id,
  };
  let url = "/api/block/getBlockKramdown";
  return request(url, data);
}

export async function getChildBlocks(
  id: BlockId
): Promise<IResGetChildBlock[]> {
  let data = {
    id: id,
  };
  let url = "/api/block/getChildBlocks";
  return request(url, data);
}

export async function transferBlockRef(
  fromID: BlockId,
  toID: BlockId,
  refIDs: BlockId[]
) {
  let data = {
    fromID: fromID,
    toID: toID,
    refIDs: refIDs,
  };
  let url = "/api/block/transferBlockRef";
  return request(url, data);
}

// **************************************** Attributes ****************************************
export async function setBlockAttrs(
  id: BlockId,
  attrs: { [key: string]: string }
) {
  let data = {
    id: id,
    attrs: attrs,
  };
  let url = "/api/attr/setBlockAttrs";
  return request(url, data);
}

export async function getBlockAttrs(
  id: BlockId
): Promise<{ [key: string]: string }> {
  let data = {
    id: id,
  };
  let url = "/api/attr/getBlockAttrs";
  return request(url, data);
}

// **************************************** SQL ****************************************

export async function sql(sql: string): Promise<any[]> {
  let sqldata = {
    stmt: sql,
  };
  let url = "/api/query/sql";
  return request(url, sqldata);
}

export async function getBlockByID(blockId: string): Promise<Block> {
  let sqlScript = `select * from blocks where id ='${blockId}'`;
  let data = await sql(sqlScript);
  return data[0];
}

export const createDocInfo = (d: any) => ({ id: d.id || d.blockID || d.rootID || d.path?.split('/').pop()?.replace('.sy', '') || '', name: d.hpath || d.hPath || d.name || d.content || '无标题', path: d.path || '', notebook: d.box || d.notebook || '' })

export async function searchDocs(keyword: string): Promise<any[]> {
  const url = "/api/filetree/searchDocs";
  const data = await request(url, { k: keyword });
  return Array.isArray(data) ? data : [];
}

// **************************************** Template ****************************************

export async function render(
  id: DocumentId,
  path: string
): Promise<IResGetTemplates> {
  let data = {
    id: id,
    path: path,
  };
  let url = "/api/template/render";
  return request(url, data);
}

export async function renderSprig(template: string): Promise<string> {
  let url = "/api/template/renderSprig";
  return request(url, { template: template });
}

// **************************************** File ****************************************

export async function getFile(path: string): Promise<any> {
  let data = { path };
  let url = "/api/file/getFile";
  try {
    return await fetchSyncPost(url, data);
  } catch {
    return null;
  }
}

export async function putFile(path: string, isDir: boolean, file: any) {
  let form = new FormData();
  form.append("path", path);
  form.append("isDir", isDir.toString());
  form.append("modTime", fileModificationTime().toString());
  form.append("file", file);
  form.append("app", (window as any).siyuan?.appId || "");
  return checkedRequest("/api/file/putFile", form);
}

export const fileModificationTime = () => Date.now()

export async function removeFile(path: string) {
  const response: IWebSocketData = await fetchSyncPost('/api/file/removeFile', {
    path,
    app: (window as any).siyuan?.appId || '',
  })
  if (response.code !== 0 && !/path does not exist|not found|404/i.test(response.msg || '')) throw new Error(response.msg || `SiYuan API failed (${response.code}): /api/file/removeFile`)
  return response.data
}

export async function renameFile(path: string, newPath: string) {
  return checkedRequest('/api/file/renameFile', {
    path,
    newPath,
    app: (window as any).siyuan?.appId || '',
  })
}

export async function readDir(path: string, strict = false): Promise<IResReadDir> {
  let data = {
    path: path,
  };
  let url = "/api/file/readDir";
  if (!strict) return request(url, data);
  const response = await fetchSyncPost(url, data);
  if (response.code === 404) return [] as any;
  if (response.code !== 0) throw new Error(response.msg || `Cannot list directory: ${path}`);
  return response.data;
}

// **************************************** Export ****************************************

export async function exportMdContent(
  id: DocumentId
): Promise<IResExportMdContent> {
  let data = {
    id: id,
  };
  let url = "/api/export/exportMdContent";
  return request(url, data);
}

export async function exportResources(
  paths: string[],
  name: string
): Promise<IResExportResources> {
  let data = {
    paths: paths,
    name: name,
  };
  let url = "/api/export/exportResources";
  return request(url, data);
}

// **************************************** Convert ****************************************

export type PandocArgs = string;
export async function pandoc(args: PandocArgs[]) {
  let data = {
    args: args,
  };
  let url = "/api/convert/pandoc";
  return request(url, data);
}

// **************************************** Notification ****************************************

// /api/notification/pushMsg
// {
//     "msg": "test",
//     "timeout": 7000
//   }
export async function pushMsg(msg: string, timeout: number = 7000) {
  let payload = {
    msg: msg,
    timeout: timeout,
  };
  let url = "/api/notification/pushMsg";
  return request(url, payload);
}

export async function pushErrMsg(msg: string, timeout: number = 7000) {
  let payload = {
    msg: msg,
    timeout: timeout,
  };
  let url = "/api/notification/pushErrMsg";
  return request(url, payload);
}

// **************************************** Network ****************************************
export async function forwardProxy(
  url: string,
  method: string = "GET",
  payload: any = {},
  headers: any[] = [],
  timeout: number = 7000,
  contentType: string = "text/html"
): Promise<IResForwardProxy> {
  const response = await fetch('/plugin/private/siyuan-sireader/api/network/forwardProxy', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, method, timeout, contentType, headers, payload }),
  })
  const envelope = await response.json().catch(() => null)
  const result = envelope?.code === 0
    ? envelope.data
    : envelope?.data?.code === 0
      ? envelope.data.data
      : null
  if (!response.ok || !result) throw new Error(envelope?.msg || envelope?.data?.msg || `Network request failed: ${url}`)
  // 内核失败时返回的是 { code, msg }，不能当成功结果继续用，否则调用方读不到 status/body，错误原因也会丢
  if (typeof result.code === 'number' && result.code !== 0) {
    const error: any = new Error(result.msg || `Network request failed: ${url}`)
    error.kernelCode = result.code
    throw error
  }
  return result
}

export const kernelDownloadUrl = (url: string, headers: Array<{ name: string; value: string }> = []) =>
  `/plugin/private/siyuan-sireader/api/network/download?url=${encodeURIComponent(url)}&headers=${encodeURIComponent(JSON.stringify(Object.fromEntries(headers.map(header => [header.name, header.value]))))}`

// **************************************** System ****************************************

export async function bootProgress(): Promise<IResBootProgress> {
  return request("/api/system/bootProgress", {});
}

export async function version(): Promise<string> {
  return request("/api/system/version", {});
}

export async function currentTime(): Promise<number> {
  return request("/api/system/currentTime", {});
}

