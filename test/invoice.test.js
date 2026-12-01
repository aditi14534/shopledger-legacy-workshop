const assert = require('node:assert/strict');
const test = require('node:test');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');

function checkout(items, coupon = '') {
  const { subtotal, discount, tax, total } = pricing.computeTotals(items, coupon);
  return { id: 1001, items, coupon, subtotal, discount, tax, total };
}

test('invoice and reconciliation agree with the billed total and GST for a discounted mixed-rate order', () => {
  const order = checkout([
    { name: 'Rice', hsn: '1006', price: 640, qty: 1 },
    { name: 'Ghee', hsn: '0405', price: 450, qty: 1 },
  ], 'SAVE10');

  const figures = invoice.computeInvoiceFigures(order);
  assert.deepEqual(
    { total: figures.total, tax: figures.tax, discount: figures.discount },
    { total: order.total, tax: order.tax, discount: order.discount },
  );
  assert.deepEqual([figures.cgst, figures.sgst], [38.7, 38.7]);
  assert.deepEqual(figures.rows.map(({ gstPercent, lineTax }) => [gstPercent, lineTax]), [
    [5, 28.8], [12, 48.6],
  ]);
  const html = invoice.render(order);
  assert.match(html, /Total GST\)<\/td><td class="r">₹77\.40/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹1058\.40/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
  assert.equal(reports.getGstReconciliation({ orders: [order] }).mismatchCount, 0);
});

test('checkout applies the coupon before GST at each HSN rate', () => {
  const items = [
    { name: 'Rice', hsn: '1006', price: 300, qty: 2 },
    { name: 'Ghee', hsn: '0405', price: 200, qty: 1 },
  ];

  const { lines, ...totals } = pricing.computeTotals(items, 'SAVE10');

  assert.deepEqual(totals, {
    subtotal: 800, discount: 80, taxable: 720, tax: 48.6,
    cgst: 24.3, sgst: 24.3, total: 768.6,
  });
  assert.deepEqual(lines.map(({ gstPercent, discount, taxable, tax }) => ({
    gstPercent, discount, taxable, tax,
  })), [
    { gstPercent: 5, discount: 60, taxable: 540, tax: 27 },
    { gstPercent: 12, discount: 20, taxable: 180, tax: 21.6 },
  ]);
});

test('invoice applies HSN rates to discounted line values', () => {
  const order = checkout([
    { name: 'Rice', hsn: '1006', price: 300, qty: 2 },
    { name: 'Ghee', hsn: '0405', price: 200, qty: 1 },
  ], 'SAVE10');

  const { rows, ...figures } = invoice.computeInvoiceFigures(order);

  assert.deepEqual(figures, {
    subtotal: 800, discount: 80, tax: 48.6, cgst: 24.3, sgst: 24.3, total: 768.6,
  });
  assert.deepEqual(rows.map(({ hsn, gstPercent, lineTax }) => ({ hsn, gstPercent, lineTax })), [
    { hsn: '1006', gstPercent: 5, lineTax: 27 },
    { hsn: '0405', gstPercent: 12, lineTax: 21.6 },
  ]);
});

test('invoice honors the checkout percentage coupon cap', () => {
  const order = checkout([{ name: 'Rice', hsn: '1006', price: 2000, qty: 1 }], 'SAVE10');
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.discount, 150);
  assert.equal(order.total, 1942.5);
  assert.equal(figures.discount, 150);
  assert.equal(figures.total, 1942.5);
});

test('invoice sums rounded line GST and splits it like checkout', () => {
  const items = [
    { name: 'First item', price: 0.10, qty: 1, gstRate: 5 },
    { name: 'Second item', price: 0.10, qty: 1, gstRate: 5 },
  ];
  const order = checkout(items);
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.tax, 0.02);
  assert.equal(order.total, 0.22);
  assert.deepEqual(figures.rows.map(({ lineTax }) => lineTax), [0.01, 0.01]);
  assert.equal(figures.tax, 0.02);
  assert.equal(figures.cgst, 0.01);
  assert.equal(figures.sgst, 0.01);
  assert.equal(figures.total, 0.22);
});
