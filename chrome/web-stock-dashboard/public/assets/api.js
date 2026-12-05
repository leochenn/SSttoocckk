export async function api(path, {
  method = 'GET',
  body
} = {}) {
  const response = await fetch(`/stock/api/${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : {
      'Content-Type': 'application/json',
      'X-Stock-Request': '1'
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') location.assign('/stock/login');
    throw new Error(result.error || `请求失败 (${response.status})`);
  }
  return result;
}