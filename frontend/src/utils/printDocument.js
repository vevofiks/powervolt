const PRINT_TARGETS = [
  '.invoice-print-container',
  '.service-invoice-print-area',
];

function sanitizeFileName(name) {
  if (!name || typeof name !== 'string') return 'Invoice';
  return name.replace(/[/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Invoice';
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBillToName(element) {
  if (!element) return '';
  const fromData = element.getAttribute('data-bill-to-name')?.trim();
  if (fromData) return fromData;
  const billToEl = element.querySelector('.bill-to-name, .si-customer-name, [data-bill-to-name]');
  const name = billToEl?.getAttribute('data-bill-to-name')?.trim()
    || billToEl?.textContent?.trim();
  if (!name || name.toUpperCase() === 'N/A') return '';
  return name;
}

function collectDocumentStyles({ includeAllStyles = false } = {}) {
  const links = [...document.querySelectorAll('link[rel="stylesheet"]')]
    .filter((link) => {
      if (includeAllStyles) return true;
      const href = link.href || '';
      return !/(Reports|Salary|Login|Sidebar|WorkSite|AccountStatement|Landing)/i.test(href);
    })
    .map((link) => `<link rel="stylesheet" href="${link.href}">`)
    .join('\n');

  const inlineStyles = [...document.querySelectorAll('style')]
    .map((style) => style.textContent?.trim())
    .filter(Boolean)
    .map((css) => `<style>${css}</style>`)
    .join('\n');

  return `${links}\n${inlineStyles}`;
}

function waitForResources(doc) {
  return new Promise((resolve) => {
    const links = [...doc.querySelectorAll('link[rel="stylesheet"]')];
    const images = [...doc.images];
    const total = links.length + images.length;

    if (total === 0) {
      resolve();
      return;
    }

    let loaded = 0;
    const done = () => {
      loaded += 1;
      if (loaded >= total) resolve();
    };

    links.forEach((link) => {
      if (link.sheet) done();
      else {
        link.onload = done;
        link.onerror = done;
      }
    });

    images.forEach((img) => {
      if (img.complete) done();
      else {
        img.onload = done;
        img.onerror = done;
      }
    });
  });
}

function refreshPrintBody(doc, sourceElement) {
  if (!sourceElement) return;
  doc.body.innerHTML = sourceElement.outerHTML;
}

export function buildPrintableHtml({ fileName } = {}) {
  const invoiceElement = PRINT_TARGETS.map((selector) => document.querySelector(selector)).find(Boolean);
  const fallbackElement = document.querySelector('.page-wrapper, .worker-details-page, .main-content') || document.body;
  const targetElement = invoiceElement || fallbackElement;
  const printTitle = sanitizeFileName(fileName || getBillToName(invoiceElement));
  const styles = collectDocumentStyles({ includeAllStyles: !invoiceElement });

  // Remove interactive no-print controls when building isolated printable HTML for non-invoice pages
  let bodyMarkup = targetElement.outerHTML;
  if (!invoiceElement) {
    const clone = targetElement.cloneNode(true);
    clone.querySelectorAll('.no-print').forEach((el) => el.remove());
    bodyMarkup = clone.outerHTML;
  }

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <base href="${window.location.origin}/" />
    <title>${escapeHtml(printTitle)}</title>
    ${styles}
    <style>
      @page { size: A4 portrait; margin: 6mm; }
      html, body {
        margin: 0;
        padding: 0;
        background: #fff;
        height: auto;
        min-height: 0;
      }
      body {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .no-print { display: none !important; }
      .invoice-outer-border {
        -webkit-box-decoration-break: clone;
        box-decoration-break: clone;
      }
      .invoice-items-table tbody tr {
        display: table-row !important;
        visibility: visible !important;
        break-inside: auto !important;
        page-break-inside: auto !important;
      }
      .invoice-items-table td,
      .invoice-items-table th {
        visibility: visible !important;
        overflow: visible !important;
      }
      .col-product-name,
      .product-name-text {
        white-space: normal !important;
        overflow-wrap: anywhere;
        word-break: break-word;
      }
      .si-modern-table tbody tr {
        display: table-row !important;
        visibility: visible !important;
        break-inside: auto !important;
        page-break-inside: auto !important;
      }
    </style>
  </head>
  <body>${bodyMarkup}</body>
</html>`;

  return { html, printTitle, hasInvoiceContainer: Boolean(invoiceElement), element: targetElement };
}

export async function saveDocumentAsPdf({ fileName } = {}) {
  const { html, printTitle } = buildPrintableHtml({ fileName });
  if (window.powervoltDesktop?.savePdf) {
    return await window.powervoltDesktop.savePdf({ html, fileName: printTitle });
  }
  printDocument({ fileName: printTitle });
  return null;
}

/** Print invoice in an isolated frame (Web) or native Print & PDF Preview window (Desktop). */
export function printDocument({ fileName } = {}) {
  const { html, printTitle, hasInvoiceContainer, element } = buildPrintableHtml({ fileName });

  if (window.powervoltDesktop?.openPrintPreview) {
    window.powervoltDesktop.openPrintPreview({ html, fileName: printTitle }).catch(() => {
      window.print();
    });
    return;
  }

  if (!hasInvoiceContainer || !element) {
    const originalTitle = document.title;
    document.title = printTitle;
    const restoreTitle = () => {
      document.title = originalTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  Object.assign(iframe.style, {
    position: 'fixed',
    right: '0',
    bottom: '0',
    width: '0',
    height: '0',
    border: '0',
  });

  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const doc = frameWindow.document;

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 500);
  };

  const runPrint = async () => {
    const freshElement = PRINT_TARGETS.map((selector) => document.querySelector(selector)).find(Boolean);
    refreshPrintBody(doc, freshElement);

    await waitForResources(doc);
    if (doc.fonts?.ready) {
      await doc.fonts.ready;
    }

    const originalTitle = document.title;
    doc.title = printTitle;
    document.title = printTitle;

    const restoreTitle = () => {
      document.title = originalTitle;
      window.removeEventListener('afterprint', restoreTitle);
      if (frameWindow) {
        frameWindow.removeEventListener('afterprint', restoreTitle);
      }
    };

    window.addEventListener('afterprint', restoreTitle);
    frameWindow.addEventListener('afterprint', restoreTitle);

    requestAnimationFrame(() => {
      frameWindow.focus();
      frameWindow.print();
      cleanup();
    });
  };

  waitForResources(doc).then(() => {
    setTimeout(runPrint, 100);
  });
}
