import { HttpError } from '../../../../backend/src/errors.js';
// A worker request never has a network destination. Mount the same route
// handlers on this small dispatcher, with a fixed, fictional principal.
export function createRouter(user) {
  const routes = [];
  const router = {};
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD']) {
    router[method.toLowerCase()] = (paths, ...handlers) => {
      for (const path of [paths].flat())
        routes.push({ method, parts: path.split('/'), handlers });
    };
  }
  async function dispatch({ path, method = 'GET', headers = {}, body }) {
    const url = new URL(path, 'https://practice.invalid'),
      parts = url.pathname.split('/');
    if (parts[1] === 'users')
      throw new HttpError(
        403,
        'Access management is disabled in the sample workspace.',
      );
    const route = routes.find(
      (r) =>
        r.method === method &&
        r.parts.length === parts.length &&
        r.parts.every((v, i) => v.startsWith(':') || v === parts[i]),
    );
    if (!route)
      throw new HttpError(
        404,
        'This page is unavailable in the sample workspace.',
      );
    const params = Object.fromEntries(
      route.parts.flatMap((v, i) =>
        v.startsWith(':') ? [[v.slice(1), decodeURIComponent(parts[i])]] : [],
      ),
    );
    const req = {
      user,
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      params,
      body,
      get: (key) => headers[key.toLowerCase()],
    };
    let status = 200,
      payload = null;
    const responseHeaders = {},
      chunks = [],
      cleanup = [];
    const res = {
      status(code) {
        status = code;
        return this;
      },
      type(mime) {
        responseHeaders['Content-Type'] = mime;
        return this;
      },
      json(data) {
        this.type('application/json');
        payload = JSON.stringify(data);
        return this;
      },
      attachment(name) {
        responseHeaders['Content-Disposition'] =
          "attachment; filename*=UTF-8''" + encodeURIComponent(name);
        return this;
      },
      sendStatus(code) {
        status = code;
        return this;
      },
      send(data) {
        payload = data;
        return this;
      },
      write(text) {
        chunks.push(text);
        return true;
      },
      end() {
        if (chunks.length) payload = chunks.join('');
        return this;
      },
      once(event, callback) {
        if (event === 'finish') cleanup.push(callback);
      },
    };
    try {
      for (const handler of route.handlers) {
        let next = false;
        await handler(req, res, (error) => {
          if (error) throw error;
          next = true;
        });
        if (!next) break;
      }
      return { status, headers: responseHeaders, body: payload };
    } finally {
      for (const f of cleanup) f();
    }
  }
  return { router, dispatch };
}
