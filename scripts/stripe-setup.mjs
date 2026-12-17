#!/usr/bin/env node
// Makes JFit Cloud's two products, their monthly and yearly prices and the customer portal in
// Stripe, through the Stripe CLI (`stripe login` first). Test mode unless --live is given.
// No key is read or written here. Running it again changes only what differs.
//
//   node scripts/stripe-setup.mjs [--live]
//
// Plus is 9 a month or 90 a year, Pro 39 or 390; --plus, --plus-year, --pro and --pro-year change
// them. Amounts are in USD. A changed amount makes a new price; running subscriptions keep theirs.

import { execFileSync } from 'node:child_process'
import { lookupKey } from '../api/billing/stripe.js'

const args = process.argv.slice(2)
const live = args.includes('--live')
const amount = (flag, fallback) => {
  const i = args.indexOf(flag)
  const value = Number(i < 0 ? fallback : args[i + 1])
  if (!(value > 0)) {
    console.error(`Give the price in USD: ${flag} <amount>`)
    process.exit(1)
  }
  return Math.round(value * 100)
}
const PLANS = [
  { key: 'plus', name: 'JFit Plus', month: amount('--plus', 9), year: amount('--plus-year', 90) },
  { key: 'pro', name: 'JFit Pro', month: amount('--pro', 39), year: amount('--pro-year', 390) }
]

function stripe(method, path, params = []) {
  const data = params.flatMap(([k, v]) => ['-d', `${k}=${v}`])
  const out = execFileSync('stripe', [method, path, ...data, ...(live ? ['--live'] : [])], { encoding: 'utf8' })
  const body = JSON.parse(out)
  if (body.error && !(method === 'get' && body.error.code === 'resource_missing')) {
    console.error(`Stripe: ${body.error.message}`)
    process.exit(1)
  }
  return body
}

const offered = []
for (const plan of PLANS) {
  const product = `jfit_${plan.key}`
  if (stripe('get', `/v1/products/${product}`).error) {
    stripe('post', '/v1/products', [['id', product], ['name', plan.name], ['metadata[jfit_plan]', plan.key]])
    console.log(`product ${product} created`)
  }
  const prices = []
  for (const interval of ['month', 'year']) {
    const key = lookupKey(plan.key, interval)
    const have = stripe('get', '/v1/prices', [['lookup_keys[]', key], ['active', 'true']]).data[0]
    let id = have?.id
    if (!have || have.unit_amount !== plan[interval] || have.currency !== 'usd') {
      id = stripe('post', '/v1/prices', [
        ['product', product], ['currency', 'usd'], ['unit_amount', plan[interval]], ['recurring[interval]', interval],
        ['lookup_key', key], ['transfer_lookup_key', 'true'], ['metadata[jfit_plan]', plan.key]
      ]).id
      console.log(`price ${key}: ${plan[interval] / 100} USD created (${id})`)
    } else console.log(`price ${key}: ${have.unit_amount / 100} USD already there`)
    prices.push(id)
  }
  offered.push({ product, prices })
}

const portal = [
  ['features[subscription_update][enabled]', 'true'],
  ['features[subscription_update][default_allowed_updates][0]', 'price'],
  ['features[subscription_update][proration_behavior]', 'create_prorations'],
  ...offered.flatMap((p, i) => [
    [`features[subscription_update][products][${i}][product]`, p.product],
    ...p.prices.map((id, j) => [`features[subscription_update][products][${i}][prices][${j}]`, id])
  ]),
  ['features[subscription_cancel][enabled]', 'true'],
  ['features[subscription_cancel][mode]', 'at_period_end'],
  ['features[payment_method_update][enabled]', 'true'],
  ['features[invoice_history][enabled]', 'true'],
  ['metadata[jfit]', '1']
]
const config = stripe('get', '/v1/billing_portal/configurations', [['active', 'true'], ['limit', 100]]).data.find(c => c.metadata?.jfit)
stripe('post', '/v1/billing_portal/configurations' + (config ? `/${config.id}` : ''), portal)
console.log(`customer portal ${config ? 'updated' : 'created'} (${live ? 'live' : 'test'} mode)`)
