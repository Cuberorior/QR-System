import { jsPDF } from 'jspdf';
import logoUrl from '../../assets/Sydneywide Homes Logo.png';

function loadLogo() {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to load the company logo.'));
    image.src = logoUrl;
  });
}

export async function createQrPoster(site, keys, canvasPrefix = 'qr') {
  const logo = await loadLogo();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  keys.forEach((key, index) => {
    const canvas = document.querySelector(`#${canvasPrefix}-${key} canvas`);
    if (!canvas) throw new Error('QR code is not ready.');
    if (index) pdf.addPage();
    const logoWidth = Math.min(85, 28 * logo.width / logo.height);
    const logoHeight = logoWidth * logo.height / logo.width;
    pdf.addImage(logo, 'PNG', (210 - logoWidth) / 2, 20, logoWidth, logoHeight);
    pdf.setTextColor(16, 42, 86);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(30);
    pdf.text(`${key === 'entry' ? 'ENTRY' : 'EXIT'} QR`, 105, 75, { align: 'center' });
    pdf.setFontSize(18);
    const name = pdf.splitTextToSize(site.name, 170).slice(0, 2);
    pdf.text(name, 105, 88, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(12);
    pdf.text(String(site.siteCode), 105, 104, { align: 'center' });
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 40, 112, 130, 130);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(18);
    pdf.text(`Scan to ${key === 'entry' ? 'enter' : 'exit'}`, 105, 256, { align: 'center' });
  });
  return pdf;
}

export async function downloadQrPoster(site, key, prefix) {
  const pdf = await createQrPoster(site, [key], prefix);
  pdf.save(`${site.siteCode}-${key}-QR.pdf`);
}

export async function printQrPosters(site, prefix) {
  // Open synchronously in the click handler so browser popup blockers allow it.
  const printWindow = window.open('', '_blank');
  if (!printWindow) throw new Error('Allow pop-ups to print QR posters.');
  try {
    const doc = printWindow.document;
    doc.title = `${site.siteCode} QR posters`;
    const style = doc.createElement('style');
    style.textContent = `@page { size: A4; margin: 0; }
      * { box-sizing: border-box; } body { margin: 0; font-family: Arial, sans-serif; color: #102a56; }
      .poster { height: 297mm; padding: 20mm 20mm 15mm; text-align: center; break-after: page; }
      .poster:last-child { break-after: auto; } .logo { width: auto; height: auto; max-width: 85mm; max-height: 28mm; object-fit: contain; }
      h1 { margin: 20mm 0 5mm; font-size: 30pt; } h2 { margin: 0 0 3mm; font-size: 18pt; }
      p { margin: 0; } .qr { display: block; width: 130mm; height: 130mm; margin: 8mm auto; image-rendering: pixelated; }
      .instruction { font-weight: bold; font-size: 18pt; }`;
    doc.head.appendChild(style);
    const images = [];
    for (const key of ['entry', 'exit']) {
      const canvas = document.querySelector(`#${prefix}-${key} canvas`);
      if (!canvas) throw new Error('QR code is not ready.');
      const section = doc.createElement('section');
      section.className = 'poster';
      const logo = doc.createElement('img');
      logo.className = 'logo';
      logo.alt = 'Sydneywide Homes';
      images.push(new Promise((resolve, reject) => { logo.onload = resolve; logo.onerror = reject; }));
      logo.src = logoUrl;
      const heading = doc.createElement('h1');
      heading.textContent = `${key.toUpperCase()} QR`;
      const name = doc.createElement('h2');
      name.textContent = site.name;
      const code = doc.createElement('p');
      code.textContent = site.siteCode;
      const qr = doc.createElement('img');
      qr.className = 'qr';
      qr.alt = `${key} QR code`;
      images.push(new Promise((resolve, reject) => { qr.onload = resolve; qr.onerror = reject; }));
      qr.src = canvas.toDataURL('image/png');
      const instruction = doc.createElement('p');
      instruction.className = 'instruction';
      instruction.textContent = `Scan to ${key === 'entry' ? 'enter' : 'exit'}`;
      section.append(logo, heading, name, code, qr, instruction);
      doc.body.appendChild(section);
    }
    await Promise.all(images);
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    printWindow.close();
    throw error;
  }
}
