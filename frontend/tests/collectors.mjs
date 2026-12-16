import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } })
try {
  const { schemas, schemaById, schemaForFile } = await server.ssrLoadModule('/src/collectors/index.ts')
  const { fieldsForInstance, missingRequired, generate, instancesOf, newInstance, parseDoc, getPath, setPath } = await server.ssrLoadModule('/src/collectors/schema.ts')
  const { deepEqual, editField, addInstance, removeInstance } = await server.ssrLoadModule('/src/collectors/patch.ts')
  const { SchemaForm } = await server.ssrLoadModule('/src/views/SchemaForm.tsx')
  const samples = JSON.parse(readFileSync(new URL('../../internal/catalog/samples.json', import.meta.url)))
  assert.deepEqual(schemas.map(s => s.id).sort(), Object.keys(samples).sort())
  const values = { number: 2, string: 'test', password: 'test', text: 'test', list: ['test'], ordered: ['a b', 'a b'],
    secrets: ['test'], numlist: [1, 2], bool: true, kv: { test: 'value' }, boolmap: { test: false } }
  function example(f) {
    if (f.type === 'select') return f.options[0]
    if (f.type === 'rows') return [f.fields.reduce((obj, child) => setPath(obj, child.path, example(child)), {})]
    return values[f.type]
  }
  function checkFields(id, row, fields, prefix = '') {
    for (const [key, v] of Object.entries(row)) {
      const path = prefix + key
      const f = fields.find(x => x.path === path)
      if (!f && typeof v === 'object' && !Array.isArray(v)) {
        checkFields(id, v, fields, path + '.')
        continue
      }
      assert.ok(f, id + '.' + path)
      if (f.type === 'rows') {
        for (const child of v) checkFields(id, child, f.fields)
      } else {
        const sample = example(f)
        assert.equal(Array.isArray(v), Array.isArray(sample), id + '.' + path)
        assert.equal(typeof v, typeof sample, id + '.' + path)
        if (Array.isArray(v)) for (const x of v) assert.equal(typeof x, typeof sample[0], id + '.' + path)
      }
    }
  }
  let count = 0
  for (const schema of schemas) {
    const { id, input, fields } = schema
    assert.equal(input, samples[id].input, id)
    assert.ok(fields.length > 0 && new Set(fields.map(f => f.path)).size === fields.length, id)
    const text = generate(schema)
    const { doc, error } = parseDoc(text)
    assert.ok(doc, id + ' ' + error)
    const rows = instancesOf(doc, input)
    assert.ok(deepEqual(rows[0], newInstance(schema)), id)
    assert.equal(schemaForFile('conf/' + schema.file + '-2.conf', Object.keys(doc.inputs), text)?.id, id)
    assert.ok(renderToStaticMarkup(createElement(SchemaForm, { schema, instances: rows })).length > 0, id)
    if (!schema.sample) continue
    checkFields(id, rows[0], fields)
    assert.equal(schema.single, !Array.isArray(doc.inputs[input]), id)
    for (const f of fields) {
      const value = example(f)
      const changed = editField(text, doc, input, 0, f.path, value)
      const next = parseDoc(changed).doc
      assert.ok(next, id + '.' + f.path)
      assert.ok(deepEqual(getPath(instancesOf(next, input)[0], f.path), value), id + '.' + f.path)
      for (const other of Object.keys(doc.inputs)) if (other !== input) assert.deepEqual(next.inputs[other], doc.inputs[other])
      count++
    }
    if (!schema.single) {
      const twice = addInstance(text, doc, schema)
      const added = parseDoc(twice).doc
      assert.equal(instancesOf(added, input).length, 2, id)
      assert.deepEqual(parseDoc(removeInstance(twice, added, input, 1)).doc, doc, id)
    }
  }
  const old = { url: 'http://localhost:18083/api/v5/prometheus/stats' }
  const emqx = schemaForFile('custom.conf', ['prom'], '[[inputs.prom]]\nurl = "' + old.url + '"')
  assert.equal(emqx.id, 'emqx')
  assert.equal(fieldsForInstance(emqx, old)[0].path, 'url')
  assert.deepEqual(missingRequired(emqx, old), [])
  const consul = schemaById.get('consul')
  const modern = { urls: ['http://localhost:9107/metrics'] }
  assert.ok(fieldsForInstance(consul, modern).some(f => f.path === 'urls' && f.type === 'list'))
  assert.deepEqual(missingRequired(consul, modern), [])
  assert.equal(schemaForFile('mixed.conf', ['prom'], '[[inputs.prom]]\nsource="consul"\n[[inputs.prom]]\nsource="emqx"').id, 'prom')
  console.log(schemas.length + ' collector forms, ' + count + ' field edits passed')
} finally {
  await server.close()
}
