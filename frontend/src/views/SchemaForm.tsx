import { useState } from 'react'
import { Button, Collapse, Form, Input, InputNumber, Select, Switch, Tabs, Tooltip, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { type CollectorSchema, type Field, fieldsForInstance, getPath, setPath } from '../collectors/schema'

type Obj = Record<string, any>

function KV({ value, onChange, bool }: { bool?: boolean; value: Obj; onChange: (v: Obj) => void }) {
  const rows = Object.entries(value ?? {})
  const [draft, setDraft] = useState<[string, string | boolean]>(['', bool ? false : ''])
  const set = (i: number, k: string, v: string | boolean) => {
    const next = rows.map((r, j) => (j === i ? [k, v] : r))
    onChange(Object.fromEntries(next.filter(([key]) => key !== '')))
  }
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: 'flex', gap: 6 }}>
          <Input value={k} style={{ width: 200 }} onChange={(e) => set(i, e.target.value, v)} />
          {bool ? <Switch checked={v} onChange={(b) => set(i, k, b)} /> : <Input value={String(v)} onChange={(e) => set(i, k, e.target.value)} />}
          <Button icon={<DeleteOutlined />} onClick={() => onChange(Object.fromEntries(rows.filter((_, j) => j !== i)))} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <Input placeholder={bool ? '主题' : '键名'} style={{ width: 200 }} value={draft[0]} onChange={(e) => setDraft([e.target.value, draft[1]])} />
        {bool ? <Switch checked={!!draft[1]} onChange={(b) => setDraft([draft[0], b])} /> :
          <Input placeholder="值" value={String(draft[1])} onChange={(e) => setDraft([draft[0], e.target.value])} />}
        <Button icon={<PlusOutlined />} disabled={!draft[0]} onClick={() => { onChange({ ...value, [draft[0]]: draft[1] }); setDraft(['', bool ? false : '']) }} />
      </div>
    </div>
  )
}

function TableRows({ field, rows, onChange }: { field: Field; rows: Obj[]; onChange: (v: Obj[]) => void }) {
  const fields = field.fields ?? []
  const [opened, setOpened] = useState<string[]>([])
  const add = () => {
    let next: Obj = {}
    for (const f of fields) if (f.default !== undefined && (f.emit || f.required)) next = setPath(next, f.path, f.default)
    setOpened([...opened, String(rows.length)])
    onChange([...rows, next])
  }
  return <div>
    {rows.length > 0 && <Collapse size="small" activeKey={opened} onChange={(keys) => setOpened(Array.isArray(keys) ? keys : [keys])}
      items={rows.map((row, i) => ({
        key: String(i),
        label: [field.label, i + 1, row.name ?? row.prefix ?? row.flow_type].join(' '),
        extra: <Button size="small" type="text" danger title="删除此项" icon={<DeleteOutlined />} onClick={(e) => {
          e.stopPropagation()
          onChange(rows.filter((_, j) => j !== i))
          setOpened([])
        }} />,
        children: fields.map((f) => <Form.Item key={f.path} label={f.label} required={f.required} tooltip={f.help} extra={<code>{f.path}</code>}>
          <Control f={f} value={getPath(row, f.path)}
            onChange={(v) => onChange(rows.map((r, j) => i === j ? setPath(r, f.path, v) : r))} />
        </Form.Item>),
      }))} />}
    <Button type="dashed" style={{ marginTop: 6 }} icon={<PlusOutlined />} onClick={add}>添加{field.label}</Button>
  </div>
}

export function Control({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: unknown) => void }) {
  const ph = f.placeholder ?? (f.default !== undefined && typeof f.default !== 'object' ? String(f.default) : undefined)
  switch (f.type) {
    case 'ordered':
    case 'secrets': {
      // Command arguments and parallel lists may contain duplicate values and spaces.
      const items: string[] = Array.isArray(value) ? value : []
      return <div style={{ display: 'grid', gap: 6 }}>
        {items.map((item, i) => {
          const secret = f.type === 'secrets' || (f.path === 'args' && /password|secret|token/i.test(items[i - 1] ?? ''))
          const Editor = secret ? Input.Password : Input
          return <div key={i} style={{ display: 'flex', gap: 6 }}>
            <span style={{ alignSelf: 'center' }}>{i + 1}</span>
            <Editor autoComplete="off" value={item}
              onChange={(e) => onChange(items.map((x, j) => i === j ? e.target.value : x))} />
            <Button icon={<DeleteOutlined />} onClick={() => onChange(items.filter((_, j) => j !== i))} />
          </div>
        })}
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => onChange([...items, ''])}>添加一项</Button>
      </div>
    }
    case 'rows':
      return <TableRows field={f} rows={Array.isArray(value) ? value : []} onChange={onChange} />
    case 'bool':
      return <Switch checked={(value ?? f.default ?? false) as boolean} onChange={onChange} />
    case 'number':
      return <InputNumber value={value as number | null} placeholder={ph} style={{ width: 200 }} onChange={(v) => onChange(v ?? undefined)} />
    case 'password':
      return <Input.Password value={(value ?? '') as string} placeholder={ph} autoComplete="new-password" onChange={(e) => onChange(e.target.value)} />
    case 'select':
      return <Select allowClear value={value as string | undefined} placeholder={f.default ? `默认 ${String(f.default)}` : '使用默认值'} style={{ width: 260 }}
        options={(f.options ?? []).map((o) => ({ value: o, label: o }))} onChange={(v) => onChange(v)} />
    case 'list':
      return <Select mode="tags" open={false} suffixIcon={null} value={(value ?? []) as string[]} placeholder={ph ? `${ph}，回车添加` : '输入后回车添加'} tokenSeparators={[',', ' ']} onChange={onChange} />
    case 'numlist':
      return <Select mode="tags" open={false} suffixIcon={null} value={Array.isArray(value) ? value.map(String) : []} placeholder="输入数字后回车添加" tokenSeparators={[',', ' ']}
        onChange={(v: string[]) => onChange(v.map(Number).filter((n) => Number.isFinite(n)))} />
    case 'boolmap':
    case 'kv':
      return <KV bool={f.type === 'boolmap'} value={(value ?? {}) as Obj} onChange={onChange} />
    case 'text':
      return <Input.TextArea value={(value ?? '') as string} autoSize={{ minRows: 2, maxRows: 8 }} onChange={(e) => onChange(e.target.value)} />
    default:
      return <Input value={(value ?? '') as string} placeholder={ph} onChange={(e) => onChange(e.target.value)} />
  }
}

function InstanceForm({ schema, inst, onEdit }: { schema: CollectorSchema; inst: Obj; onEdit: (path: string, value: unknown) => void }) {
  const [adv, setAdv] = useState(false)
  const fields = fieldsForInstance(schema, inst)
  const groups: string[] = []
  for (const f of fields) if (!groups.includes(f.group)) groups.push(f.group)
  // an advanced field that already has a value is always shown
  const visible = (f: Field) => adv || !f.advanced || getPath(inst, f.path) !== undefined
  const hidden = fields.filter((f) => !visible(f)).length

  return (
    <Form layout="horizontal" labelCol={{ flex: '190px' }} labelAlign="left" labelWrap colon={false} size="middle">
      {groups.map((g) => {
        const fs = fields.filter((f) => f.group === g && visible(f))
        if (!fs.length) return null
        return (
          <div key={g} style={{ marginBottom: 8 }}>
            <Typography.Text type="secondary" style={{ fontSize: 12, letterSpacing: 1 }}>{g}</Typography.Text>
            <div style={{ borderTop: '1px solid #eef0f3', marginTop: 4, paddingTop: 12 }}>
              {fs.map((f) => (
                <Form.Item key={f.path} required={f.required} style={{ marginBottom: 14 }}
                  label={<span>{f.label}{f.help && <Tooltip title={f.help}><QuestionCircleOutlined style={{ marginLeft: 6, color: '#9ca3af' }} /></Tooltip>}</span>}
                  extra={<code style={{ fontSize: 11, color: '#9ca3af' }}>{f.path}</code>}>
                  <Control f={f} value={getPath(inst, f.path)} onChange={(v) => onEdit(f.path, v)} />
                </Form.Item>
              ))}
            </div>
          </div>
        )
      })}
      {(hidden > 0 || adv) && <Button type="link" style={{ paddingLeft: 0 }} onClick={() => setAdv(!adv)}>{adv ? '收起高级选项' : `显示高级选项（${hidden}）`}</Button>}
    </Form>
  )
}

/** Form for all [[inputs.x]] instances in one conf file. */
export function SchemaForm({ schema, instances, onEdit, onAdd, onRemove }: {
  schema: CollectorSchema; instances: Obj[]
  onEdit: (index: number, path: string, value: unknown) => void; onAdd: () => void; onRemove: (index: number) => void
}) {
  const [active, setActive] = useState('0')
  if (schema.single && instances.length === 1) return <InstanceForm schema={schema} inst={instances[0]} onEdit={(p, v) => onEdit(0, p, v)} />
  const idx = Math.min(Number(active), instances.length - 1)
  const label = (inst: Obj, i: number) => {
    const main = schema.fields.find((f) => f.required && (f.type === 'string' || f.type === 'list'))
    const v = main ? getPath(inst, main.path) : undefined
    const s = Array.isArray(v) ? v[0] : v
    return s ? String(s).replace(/^[a-z+]+:\/\/([^@/]*@)?/, '').slice(0, 28) : `实例 ${i + 1}`
  }
  return (
    <Tabs type="editable-card" size="small" activeKey={String(idx)} onChange={setActive}
      onEdit={(key, action) => {
        if (action === 'add') { onAdd(); setActive(String(instances.length)) }
        else { const i = Number(key); onRemove(i); setActive(String(Math.max(0, i - 1))) }
      }}
      items={instances.map((inst, i) => ({
        key: String(i), label: label(inst, i), closable: instances.length > 1,
        children: <InstanceForm schema={schema} inst={inst} onEdit={(path, v) => onEdit(i, path, v)} />,
      }))} />
  )
}
