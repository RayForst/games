// Надстройка над app.json. Префикс путей веб-сборки (`experiments.baseUrl`) в app.json равен `/games` —
// так нужно GitHub Pages. Свой сервер отдаёт игру из корня домена: сборка там идёт с `WEB_BASE_URL=`
// (пустая строка — без префикса), см. `server/deploy/build-web.sh`.
module.exports = ({ config }) => {
  const baseUrl = process.env.WEB_BASE_URL;
  if (baseUrl === undefined) return config;
  return { ...config, experiments: { ...config.experiments, baseUrl } };
};
