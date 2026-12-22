import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Transaction } from '../types';
import { formatCurrency, formatTransactionId, formatTxDateTime } from '../lib/utils';
import { format } from 'date-fns';

export function generateTransactionInvoicePDF(transaction: Transaction, transactionIndex?: number): void {
  const doc = new jsPDF('p', 'pt', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;

  const txnId = formatTransactionId(transaction.id, transactionIndex);
  const isPaidInFull = (transaction.due || 0) <= 0;
  const isPreOrder = transaction.workStatus === 'Pre-Order' || transaction.items?.some(i => i.isPreOrder);

  // --- 1. HEADER BRANDING ---
  // Top accent bar
  doc.setFillColor(217, 119, 6); // Amber-600
  doc.rect(0, 0, pageWidth, 6, 'F');

  // Company Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42); // Slate-900
  doc.text('ALL CELLULAR & REPAIR TEMPE', margin, 38);

  // Subtitle / Store Tagline
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139); // Slate-500
  doc.text('Professional Device Repair • Genuine Accessories • Phone Sales • Unlocking', margin, 52);
  doc.text('Store Location: Tempe, AZ  |  Quality Guaranteed Parts & Service', margin, 64);

  // Invoice / Receipt Badge on Right
  const badgeX = pageWidth - margin - 170;
  const badgeY = 22;
  const badgeWidth = 170;
  const badgeHeight = 48;

  doc.setFillColor(248, 250, 252); // Slate-50
  doc.setDrawColor(226, 232, 240); // Slate-200
  doc.roundedRect(badgeX, badgeY, badgeWidth, badgeHeight, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('CUSTOMER INVOICE', badgeX + 12, badgeY + 18);

  doc.setFontSize(10);
  doc.setTextColor(217, 119, 6);
  doc.text(`Receipt #: ${txnId}`, badgeX + 12, badgeY + 32);

  doc.setFontSize(8);
  if (isPaidInFull) {
    doc.setTextColor(16, 185, 129); // Emerald-600
    doc.text('STATUS: PAID IN FULL', badgeX + 12, badgeY + 43);
  } else {
    doc.setTextColor(225, 29, 72); // Rose-600
    doc.text(`STATUS: BALANCE DUE ($${(transaction.due || 0).toFixed(2)})`, badgeX + 12, badgeY + 43);
  }

  // Divider line
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(1);
  doc.line(margin, 76, pageWidth - margin, 76);

  // --- 2. CUSTOMER & ORDER INFO BOXES ---
  const infoBoxY = 86;
  const infoBoxHeight = 82;
  const colWidth = (contentWidth - 14) / 2;

  // Left Box: Bill To / Customer Information
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, infoBoxY, colWidth, infoBoxHeight, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO / CUSTOMER', margin + 12, infoBoxY + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(transaction.customer?.name || 'Walk-In Customer', margin + 12, infoBoxY + 31);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const phoneStr = transaction.customer?.phone ? `Phone: ${transaction.customer.phone}` : 'Phone: Not on file';
  doc.text(phoneStr, margin + 12, infoBoxY + 45);

  const emailStr = transaction.customer?.email ? `Email: ${transaction.customer.email}` : '';
  if (emailStr) {
    doc.text(emailStr, margin + 12, infoBoxY + 58);
  }

  if (transaction.customer?.warranty) {
    doc.setTextColor(180, 83, 9);
    doc.setFont('helvetica', 'bold');
    doc.text(`Warranty Period: ${transaction.customer.warranty}`, margin + 12, infoBoxY + (emailStr ? 71 : 58));
  } else if (transaction.customer?.idType && transaction.customer?.idNumber) {
    doc.setTextColor(100, 116, 139);
    doc.text(`ID (${transaction.customer.idType}): ${transaction.customer.idNumber}`, margin + 12, infoBoxY + (emailStr ? 71 : 58));
  }

  // Right Box: Transaction & Payment Metadata
  const rightColX = margin + colWidth + 14;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(rightColX, infoBoxY, colWidth, infoBoxHeight, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('ORDER & PAYMENT DETAILS', rightColX + 12, infoBoxY + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  doc.text(`Date & Time: ${formatTxDateTime(transaction.date, transaction.createdAt)}`, rightColX + 12, infoBoxY + 30);
  
  let paymentMethodLabel: string = transaction.paymentMethod;
  if (transaction.paymentSplit) {
    const parts = [];
    if (transaction.paymentSplit.cash > 0) parts.push(`Cash: $${transaction.paymentSplit.cash.toFixed(2)}`);
    if (transaction.paymentSplit.card > 0) parts.push(`Card: $${transaction.paymentSplit.card.toFixed(2)}`);
    if (transaction.paymentSplit.zelle > 0) parts.push(`Zelle: $${transaction.paymentSplit.zelle.toFixed(2)}`);
    paymentMethodLabel = `Split (${parts.join(', ')})`;
  }
  doc.text(`Payment: ${paymentMethodLabel}`, rightColX + 12, infoBoxY + 44);

  const workStatusText = transaction.workStatus || (transaction.type === 'income' ? 'Completed' : transaction.type.toUpperCase());
  doc.text(`Work Status: ${workStatusText}`, rightColX + 12, infoBoxY + 58);

  if (transaction.cashReceived && transaction.cashReceived > 0) {
    doc.text(`Cash Tendered: $${transaction.cashReceived.toFixed(2)} | Change: $${(transaction.changeDue || 0).toFixed(2)}`, rightColX + 12, infoBoxY + 71);
  } else if (transaction.note) {
    doc.text(`Reference Note: ${transaction.note.slice(0, 38)}`, rightColX + 12, infoBoxY + 71);
  }

  // --- 3. ITEM TABLE PREPARATION ---
  const hasItems = transaction.items && transaction.items.length > 0;
  
  const tableHead = [['#', 'Item / Service Category', 'Device Specs & Details', 'Qty', 'Unit Price', 'Total']];
  
  let tableBody: any[] = [];
  if (hasItems) {
    tableBody = transaction.items.map((item, idx) => {
      const specsParts = [];
      if (item.brand || item.model) specsParts.push(`${item.brand || ''} ${item.model || ''}`.trim());
      if (item.quality) specsParts.push(`Quality: ${item.quality}`);
      if (item.imei) specsParts.push(`IMEI: ${item.imei}`);
      if (item.storage) specsParts.push(`Storage: ${item.storage}`);
      if (item.color) specsParts.push(`Color: ${item.color}`);
      if (item.carrier) specsParts.push(`Carrier: ${item.carrier}`);
      if (item.phoneNumber) specsParts.push(`Phone: ${item.phoneNumber}`);
      if (item.warranty) specsParts.push(`Security: ${item.warranty}`);
      if (item.isPreOrder) specsParts.push(`[PRE-ORDER]`);
      if (item.advance && item.advance > 0) specsParts.push(`Item Advance: $${item.advance.toFixed(2)}`);

      const specsText = specsParts.length > 0 ? specsParts.join(' | ') : '-';
      const itemTotal = item.amount * item.quantity;

      return [
        (idx + 1).toString(),
        item.category,
        specsText,
        item.quantity.toString(),
        formatCurrency(item.amount),
        formatCurrency(itemTotal),
      ];
    });
  } else {
    tableBody = [
      [
        '1',
        transaction.category,
        transaction.note || 'Service / Product item',
        '1',
        formatCurrency(transaction.amount),
        formatCurrency(transaction.amount),
      ]
    ];
  }

  // Generate Table
  autoTable(doc, {
    startY: infoBoxY + infoBoxHeight + 12,
    margin: { left: margin, right: margin },
    head: tableHead,
    body: tableBody,
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42], // Slate-900
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 6,
      halign: 'left',
    },
    columnStyles: {
      0: { cellWidth: 24, halign: 'center' },
      1: { cellWidth: 120, fontStyle: 'bold' },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 35, halign: 'center' },
      4: { cellWidth: 65, halign: 'right' },
      5: { cellWidth: 70, halign: 'right', fontStyle: 'bold' },
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 5.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
      overflow: 'linebreak',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  // --- 4. FINANCIAL TOTALS & BREAKDOWN SUMMARY ---
  const finalY = (doc as any).lastAutoTable?.finalY || (infoBoxY + infoBoxHeight + 100);
  const summaryBoxWidth = 230;
  const summaryBoxX = pageWidth - margin - summaryBoxWidth;
  const summaryBoxY = finalY + 12;

  // Draw Financial Summary Panel
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  
  let summaryHeight = 96;
  if (transaction.discount > 0) summaryHeight += 14;
  if (transaction.tax > 0) summaryHeight += 14;
  if (transaction.advance > 0) summaryHeight += 14;

  doc.roundedRect(summaryBoxX, summaryBoxY, summaryBoxWidth, summaryHeight, 6, 6, 'FD');

  let currentSummaryY = summaryBoxY + 18;

  // Subtotal
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Subtotal:', summaryBoxX + 14, currentSummaryY);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrency(transaction.subTotal || transaction.amount), summaryBoxX + summaryBoxWidth - 14, currentSummaryY, { align: 'right' });
  currentSummaryY += 14;

  // Discount
  if (transaction.discount > 0) {
    doc.setTextColor(225, 29, 72);
    doc.text('Discount:', summaryBoxX + 14, currentSummaryY);
    doc.text(`-${formatCurrency(transaction.discount)}`, summaryBoxX + summaryBoxWidth - 14, currentSummaryY, { align: 'right' });
    currentSummaryY += 14;
  }

  // Tax
  if (transaction.tax > 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('Tax:', summaryBoxX + 14, currentSummaryY);
    doc.setTextColor(15, 23, 42);
    doc.text(`+${formatCurrency(transaction.tax)}`, summaryBoxX + summaryBoxWidth - 14, currentSummaryY, { align: 'right' });
    currentSummaryY += 14;
  }

  // Total Amount (Net)
  doc.setDrawColor(203, 213, 225);
  doc.line(summaryBoxX + 14, currentSummaryY - 4, summaryBoxX + summaryBoxWidth - 14, currentSummaryY - 4);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total:', summaryBoxX + 14, currentSummaryY + 8);
  doc.text(formatCurrency(transaction.amount), summaryBoxX + summaryBoxWidth - 14, currentSummaryY + 8, { align: 'right' });
  currentSummaryY += 22;

  // Advance Paid
  if (transaction.advance > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(16, 185, 129);
    doc.text('Advance Deposit Paid:', summaryBoxX + 14, currentSummaryY);
    doc.text(`-${formatCurrency(transaction.advance)}`, summaryBoxX + summaryBoxWidth - 14, currentSummaryY, { align: 'right' });
    currentSummaryY += 14;
  }

  // Balance Due Banner
  const dueAmount = transaction.due || 0;
  if (dueAmount > 0) {
    doc.setFillColor(254, 242, 242); // Rose-50
    doc.setDrawColor(254, 205, 211); // Rose-200
    doc.roundedRect(summaryBoxX + 10, currentSummaryY - 4, summaryBoxWidth - 20, 22, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(225, 29, 72);
    doc.text('BALANCE DUE:', summaryBoxX + 16, currentSummaryY + 11);
    doc.text(formatCurrency(dueAmount), summaryBoxX + summaryBoxWidth - 16, currentSummaryY + 11, { align: 'right' });
  } else {
    doc.setFillColor(236, 253, 245); // Emerald-50
    doc.setDrawColor(167, 243, 208); // Emerald-200
    doc.roundedRect(summaryBoxX + 10, currentSummaryY - 4, summaryBoxWidth - 20, 22, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(16, 185, 129);
    doc.text('AMOUNT DUE:', summaryBoxX + 16, currentSummaryY + 11);
    doc.text('$0.00 (PAID)', summaryBoxX + summaryBoxWidth - 16, currentSummaryY + 11, { align: 'right' });
  }

  // --- 5. REPAIR CHECKLIST (IF APPLICABLE) OR NOTES SECTION ---
  const leftSideWidth = contentWidth - summaryBoxWidth - 16;
  let leftSideY = summaryBoxY;

  // Diagnostic Checklist
  if (transaction.repairChecklist && transaction.repairChecklist.length > 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, leftSideY, leftSideWidth, summaryHeight, 6, 6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('MULTI-POINT REPAIR DIAGNOSTIC CHECKLIST', margin + 12, leftSideY + 16);

    let checkY = leftSideY + 30;
    const halfItems = Math.ceil(transaction.repairChecklist.length / 2);
    const col2X = margin + leftSideWidth / 2 + 6;

    transaction.repairChecklist.forEach((chk, i) => {
      const isCol2 = i >= halfItems;
      const curX = isCol2 ? col2X : margin + 12;
      const curY = isCol2 ? (leftSideY + 30 + (i - halfItems) * 12) : checkY;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      if (chk.checked) {
        doc.setTextColor(16, 185, 129);
        doc.text('[ PASS ]', curX, curY);
      } else {
        doc.setTextColor(148, 163, 184);
        doc.text('[  -  ]', curX, curY);
      }

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(chk.label.slice(0, 24), curX + 32, curY);

      if (!isCol2) checkY += 12;
    });
  } else {
    // Standard Terms & Notes Box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, leftSideY, leftSideWidth, summaryHeight, 6, 6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('SERVICE NOTES & INSTRUCTIONS', margin + 12, leftSideY + 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    
    const noteText = transaction.note || 'Standard device repair / retail transaction. All services performed according to shop safety standards.';
    const splitNotes = doc.splitTextToSize(noteText, leftSideWidth - 24);
    doc.text(splitNotes, margin + 12, leftSideY + 30);
  }

  // --- 6. WARRANTY & TERMS OF SERVICE FOOTER ---
  const footerY = Math.max(summaryBoxY + summaryHeight + 16, pageHeight - 110);

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY, pageWidth - margin, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('WARRANTY & SERVICE TERMS:', margin, footerY + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  const terms = [
    '• 30-Day Limited Warranty on hardware replacement parts and workmanship against manufacturer defects.',
    '• Physical drop damage, liquid or moisture intrusion, accidental cracks, and third-party tampering strictly void all warranty coverage.',
    '• Customer acknowledges testing device functions prior to leaving the store. Devices left over 30 days are subject to disposal.',
  ];
  terms.forEach((line, idx) => {
    doc.text(line, margin, footerY + 25 + idx * 9);
  });

  // Signature lines
  const sigY = footerY + 62;
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, sigY, margin + 180, sigY);
  doc.text('Customer Signature & Acceptance', margin, sigY + 10);

  doc.line(pageWidth - margin - 180, sigY, pageWidth - margin, sigY);
  doc.text('Authorized Technician Signature', pageWidth - margin - 180, sigY + 10);

  // Bottom Center Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Thank you for choosing All Cellular & Repair Tempe! Visit us again.', pageWidth / 2, pageHeight - 14, { align: 'center' });

  // Save the PDF
  const customerCleanName = transaction.customer?.name ? transaction.customer.name.replace(/[^a-zA-Z0-9]/g, '_') : 'WalkIn';
  const fileName = `Invoice_${txnId}_${customerCleanName}.pdf`;
  doc.save(fileName);
}
