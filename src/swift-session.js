'use strict';
const { Worker, parentPort, workerData, isMainThread } = require('node:worker_threads');
const { t, language, setLanguage } = require('./i18n');

// Load the interpreter only in its own worker. Project text is input to a
// bounded parser, never worker source, executable code or an import path.
if (!isMainThread && workerData?.mobileWorkbenchSwift) {
  const { liveSwift } = require('./swift-live');
  setLanguage(workerData.language);
  const fail = error => parentPort.postMessage({ error: error.message.slice(0, 512) });
  try {
    const app = liveSwift(workerData.sources, frame => parentPort.postMessage({ frame }), fail);
    parentPort.on('message', ({ id, value, locale }) => {
      if (locale) setLanguage(locale);
      else app.input(id, value);
    });
    app.start();
  } catch (error) { fail(error); }
}

function swiftSession(sources, output, failure) {
  const worker = new Worker(__filename, {
    workerData: { mobileWorkbenchSwift: true, sources, language: language() },
    resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
    execArgv: []
  });
  let stopped = false;
  const timeout = setTimeout(() => fail(t('Swift preview timed out.', 'Времето за преглед на Swift изтече.')), 10000);
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timeout);
    void worker.terminate();
  }
  function fail(message) {
    if (stopped) return;
    stop();
    failure(message);
  }
  worker.on('error', error => fail(error.message));
  worker.on('exit', () => fail(t('Local Swift preview stopped unexpectedly.', 'Локалният преглед на Swift спря неочаквано.')));
  worker.on('message', ({ frame, error }) => {
    if (stopped) return;
    clearTimeout(timeout);
    if (error) return fail(error);
    output(frame);
  });
  return {
    stop,
    language: locale => worker.postMessage({ locale }),
    input(id, value) {
      if (stopped || typeof id !== 'string' || id.length > 512) return;
      if (value !== undefined && typeof value !== 'boolean' && !Number.isFinite(value) &&
          !(typeof value === 'string' && value.length <= 4096)) return;
      worker.postMessage({ id, value });
    }
  };
}

module.exports = { swiftSession };
