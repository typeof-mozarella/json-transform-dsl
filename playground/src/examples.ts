export interface Example {
  name: string;
  program: string;
  input: string;
  schema: string;
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

const orderSchema = {
  type: 'object',
  required: ['orders'],
  properties: {
    orders: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'status', 'items'],
        properties: {
          id: { type: 'string' },
          status: { enum: ['draft', 'paid', 'shipped'] },
          coupon: { type: ['string', 'null'] },
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['sku', 'qty', 'price'],
              properties: {
                sku: { type: 'string' },
                qty: { type: 'integer' },
                price: { type: 'number' },
              },
            },
          },
        },
      },
    },
  },
};

const orders = {
  orders: [
    { id: 'A-1', status: 'paid', coupon: null, items: [{ sku: 'mug', qty: 2, price: 9.5 }] },
    { id: 'A-2', status: 'draft', coupon: 'WELCOME', items: [{ sku: 'lamp', qty: 1, price: 120 }] },
    {
      id: 'A-3',
      status: 'paid',
      coupon: 'WELCOME',
      items: [
        { sku: 'pen', qty: 3, price: 4 },
        { sku: 'desk', qty: 1, price: 30 },
      ],
    },
  ],
};

export const EXAMPLES: Example[] = [
  {
    name: 'Paid order totals',
    program: `.orders
  | filter(o => o.status == "paid")
  | map(o => {id: o.id, total: o.items | map(i => i.qty * i.price) | sum})`,
    input: json(orders),
    schema: json(orderSchema),
  },
  {
    name: 'Group by team',
    program: `let byTeam = group_by(.people, p => p.team ?? "none") in
entries(byTeam)
  | map(e => {team: e.key, count: length(e.value), names: e.value[*].name | sort})
  | sort_by(t => t.count, "desc")`,
    input: json({
      people: [
        { name: 'Ada', team: 'core' },
        { name: 'Grace', team: 'web' },
        { name: 'Linus', team: 'core' },
        { name: 'Edsger', team: null },
      ],
    }),
    schema: '',
  },
  {
    name: 'Reshape a webhook',
    program: `// what a payment provider sends vs. what our API wants
{
  external_id: .data.id,
  amount: .data.amount_cents / 100,
  currency: upper(.data.currency),
  paid_on: date_format(.data.created, "D MMM YYYY"),
  customer: .data.customer.email ?? "unknown",
  tags: .data.metadata.* | compact
}`,
    input: json({
      type: 'payment.succeeded',
      data: {
        id: 'pay_0001',
        amount_cents: 4250,
        currency: 'eur',
        created: '2024-12-08T18:30:00Z',
        customer: { email: 'someone@example.com' },
        metadata: { campaign: 'winter', source: null },
      },
    }),
    schema: '',
  },
  {
    name: 'Typos the schema catches',
    program: `.orders
  | filter(o => o.status == "payed")
  | map(o => o.items | map(i => i.qty * i.prise) | sum)`,
    input: json(orders),
    schema: json(orderSchema),
  },
  {
    name: 'A program that never ends',
    program: `// runs into the depth limit instead of hanging the tab
let loop = f => f(f) in loop(loop)`,
    input: 'null',
    schema: '',
  },
];
