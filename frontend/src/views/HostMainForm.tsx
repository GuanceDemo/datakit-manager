import { useMemo, useState } from 'react'
import { Alert, Collapse, Form, Segmented, Select, Space, Typography, message } from 'antd'
import { CodeEditor } from '../components'
import { getPath, parseDoc, type Field } from '../collectors/schema'
import { editMain, mainFields } from '../mainConfig'
import { Control } from './SchemaForm'

function compatible(field: Field, value: unknown) {
  if (value === undefined) return true
  if (field.type === 'kv') return !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(v => typeof v === 'string')
  if (field.type === 'list') return Array.isArray(value) && value.every(v => typeof v === 'string')
  return typeof value === (field.type === 'bool' ? 'boolean' : field.type)
}

export function HostMainForm({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [mode, setMode] = useState('表单')
  const { doc, error } = useMemo(() => parseDoc(value), [value])
  const groups = [...new Set(mainFields.map(f => f.group))]
  return <Space direction="vertical" style={{ width: '100%' }}>
    <Segmented value={error ? 'TOML' : mode} options={[{ label: '表单', value: '表单', disabled: !!error }, 'TOML']} onChange={v => setMode(String(v))} />
    {error && <Alert showIcon type="error" message="请在 TOML 中修复配置语法" description={error} />}
    {mode === 'TOML' || !doc ? <CodeEditor lang="toml" value={value} onChange={v => { setMode('TOML'); onChange(v) }} height="calc(100vh - 330px)" />
      : <Collapse defaultActiveKey={[groups[0]]} items={groups.map(group => ({
        key: group, label: group,
        children: <Form layout="vertical">{mainFields.filter(f => f.group === group).map(f => {
          const current = getPath(doc, f.path)
          const edit = (v: unknown) => {
            try { onChange(editMain(value, f.path, v)) } catch (e) { message.error(String(e)) }
          }
          return <Form.Item key={f.path} label={<Space>{f.label}<Typography.Text type="secondary" code>{f.path}</Typography.Text></Space>} extra={f.help}>
            {compatible(f, current) ? (f.type === 'bool'
              ? <Select value={String(current)} style={{ width: 200 }} options={[
                { value: 'undefined', label: '使用 DataKit 默认值' }, { value: 'true', label: '开启' }, { value: 'false', label: '关闭' },
              ]} onChange={v => edit(v === 'undefined' ? undefined : v === 'true')} />
              : <Control f={f} value={current} onChange={edit} />) : <Typography.Text type="secondary">当前值使用其他格式，可在 TOML 中编辑。</Typography.Text>}
          </Form.Item>
        })}</Form>,
      }))} />}
  </Space>
}
