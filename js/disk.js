// Вход через Яндекс и чтение Диска. Только GET-запросы: приложение ничего не меняет.
import { API, CLIENT_ID, OAUTH } from './config.js';

const TOKEN = 'okbsp.token';
const STATE = 'okbsp.state';

export class AuthError extends Error {}

export const configured = () => CLIENT_ID !== '';
export const loggedIn = () => localStorage.getItem(TOKEN) !== null;
export const logout = () => localStorage.removeItem(TOKEN);
export const redirectUri = () => location.origin + location.pathname;

export function login() {
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE, state);
  location.assign(OAUTH + '?' + new URLSearchParams({
    response_type: 'token', client_id: CLIENT_ID, redirect_uri: redirectUri(), state,
  }));
}

/** Забирает токен из адреса после возврата с Яндекса. Возвращает текст ошибки или ''. */
export function finishLogin() {
  if (!/^#(.*&)?(access_token|error)=/.test(location.hash)) return '';
  const p = new URLSearchParams(location.hash.slice(1));
  const expected = sessionStorage.getItem(STATE);
  sessionStorage.removeItem(STATE);
  // Токен не должен остаться в адресе и истории.
  history.replaceState(null, '', location.pathname);
  if (!expected || p.get('state') !== expected) return 'Вход не подтверждён, войдите ещё раз.';
  if (p.has('error')) return p.get('error') === 'access_denied' ? 'Доступ к Диску не разрешён.' : 'Яндекс не выполнил вход: ' + p.get('error');
  localStorage.setItem(TOKEN, p.get('access_token'));
  return '';
}

async function api(path, params) {
  let r;
  try {
    r = await fetch(API + path + '?' + new URLSearchParams(params), {
      headers: { Authorization: 'OAuth ' + localStorage.getItem(TOKEN) },
    });
  } catch {
    throw new Error('Нет связи с Яндекс Диском.');
  }
  if (r.status === 401) {
    logout();
    throw new AuthError('Вход устарел, войдите ещё раз.');
  }
  if (r.status === 403) throw new Error('Нет доступа. Проверьте, что приложению разрешено чтение всего Диска.');
  if (r.status === 404) throw new Error('На Диске нет: ' + params.path);
  if (r.status === 429) throw new Error('Слишком много запросов к Диску, повторите через минуту.');
  if (!r.ok) throw new Error('Ошибка Яндекс Диска: ' + r.status);
  return r.json();
}

/** Содержимое папки: [{name, type: 'dir'|'file'}]. Путь вида '/Папка/Проект', корень — '/'. */
export async function list(path) {
  const items = [];
  for (;;) {
    const d = await api('/resources', {
      path: 'disk:' + path, limit: 500, offset: items.length, sort: 'name',
      fields: '_embedded.total,_embedded.items.name,_embedded.items.type',
    });
    const page = d._embedded?.items ?? [];
    items.push(...page);
    if (!page.length || items.length >= d._embedded.total) return items;
  }
}

/** Временная ссылка на файл. Открывается без токена. */
export async function link(path) {
  return (await api('/resources/download', { path: 'disk:' + path })).href;
}

async function load(path) {
  const href = await link(path);
  let r;
  try {
    r = await fetch(href);
  } catch {
    throw new Error('Список файлов доступен, но содержимое файла загрузить не удалось: пропала связь или Яндекс не разрешил загрузку в страницу (CORS).');
  }
  if (!r.ok) throw new Error('Файл не загрузился: ' + r.status);
  return r;
}
export const readText = async path => (await load(path)).text();
export const readBytes = async path => (await load(path)).arrayBuffer();
