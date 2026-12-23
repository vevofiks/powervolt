const router = require('express').Router();
const { randomUUID } = require('crypto');

if (!globalThis.__pvPrintStore) {
  globalThis.__pvPrintStore = new Map();
}

const registerPrintJob = ({ html, fileName = 'Document' }) => {
  const id = randomUUID();
  globalThis.__pvPrintStore.set(id, {
    html,
    fileName,
    createdAt: Date.now(),
  });

  // Auto-expire temporary print preview HTML after 10 minutes
  setTimeout(() => {
    globalThis.__pvPrintStore.delete(id);
  }, 10 * 60 * 1000).unref();

  return id;
};

router.get('/:id', (req, res) => {
  const job = globalThis.__pvPrintStore.get(req.params.id);
  if (!job) {
    return res.status(404).send('<html><body style="font-family:sans-serif;padding:40px;"><h3>Print preview expired. Please click Print again.</h3></body></html>');
  }

  const isRaw = req.query.raw === '1';
  if (isRaw) {
    return res.type('html').send(job.html);
  }

  const toolbarHtml = `
    <style>
      @media print {
        .pv-preview-toolbar { display: none !important; }
        .pv-preview-stage { padding: 0 !important; background: #fff !important; }
        .pv-preview-paper { box-shadow: none !important; margin: 0 !important; width: 100% !important; max-width: none !important; padding: 0 !important; }
      }
      @media screen {
        body {
          margin: 0;
          background: #e2e8f0;
          font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        }
        .pv-preview-toolbar {
          position: sticky;
          top: 0;
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 20px;
          background: #0f172a;
          color: #ffffff;
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
        }
        .pv-preview-title {
          font-size: 14px;
          font-weight: 600;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pv-preview-actions {
          display: flex;
          gap: 10px;
        }
        .pv-btn {
          border: none;
          border-radius: 6px;
          padding: 8px 16px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .pv-btn-pdf {
          background: #16a34a;
          color: #ffffff;
        }
        .pv-btn-pdf:hover { background: #15803d; }
        .pv-btn-print {
          background: #2563eb;
          color: #ffffff;
        }
        .pv-btn-print:hover { background: #1d4ed8; }
        .pv-btn-close {
          background: #334155;
          color: #ffffff;
        }
        .pv-btn-close:hover { background: #475569; }
        .pv-preview-stage {
          padding: 24px 16px 40px;
          display: flex;
          justify-content: center;
        }
        .pv-preview-paper {
          background: #ffffff;
          width: 210mm;
          min-height: 297mm;
          padding: 6mm;
          box-sizing: border-box;
          box-shadow: 0 8px 30px rgba(15, 23, 42, 0.22);
        }
      }
    </style>
    <div class="pv-preview-toolbar">
      <div class="pv-preview-title">Print & PDF Preview — ${String(job.fileName).replace(/[<>&"]/g, '')}</div>
      <div class="pv-preview-actions">
        <button id="pv-btn-save-pdf" class="pv-btn pv-btn-pdf" type="button">Save as PDF</button>
        <button id="pv-btn-print" class="pv-btn pv-btn-print" type="button">Print</button>
        <button id="pv-btn-close" class="pv-btn pv-btn-close" type="button">Close</button>
      </div>
    </div>
    <script>
      window.addEventListener('DOMContentLoaded', () => {
        document.getElementById('pv-btn-save-pdf')?.addEventListener('click', async () => {
          if (window.powervoltDesktop?.savePdf) {
            await window.powervoltDesktop.savePdf({ jobId: ${JSON.stringify(req.params.id)}, fileName: ${JSON.stringify(job.fileName)} });
          }
        });
        document.getElementById('pv-btn-print')?.addEventListener('click', () => {
          if (window.powervoltDesktop?.printCurrentWindow) {
            window.powervoltDesktop.printCurrentWindow();
          } else {
            window.print();
          }
        });
        document.getElementById('pv-btn-close')?.addEventListener('click', () => {
          window.close();
        });
      });
    </script>
  `;

  // Wrap body contents inside .pv-preview-paper for crisp A4 preview while keeping @media print exact
  const wrappedHtml = job.html
    .replace(/<body([^>]*)>/i, `<body$1>${toolbarHtml}<div class="pv-preview-stage"><div class="pv-preview-paper">`)
    .replace(/<\/body>/i, '</div></div></body>');

  return res.type('html').send(wrappedHtml);
});

router.registerPrintJob = registerPrintJob;
module.exports = router;
