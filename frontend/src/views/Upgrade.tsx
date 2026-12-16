import { useState } from 'react'
import { Alert, Button, Input, Modal, Space, Table, Tag, Typography } from 'antd'
import { ArrowUpOutlined } from '@ant-design/icons'
import { api, errMsg } from '../api'
import type { Cluster, UpgradeResult, UpgradeTarget } from '../types'

const key = (t: UpgradeTarget) => [t.namespace, t.kind, t.name, t.container].join('/')

export function UpgradeButton({ cluster, refresh }: { cluster: Cluster; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [image, setImage] = useState('')
  const [rows, setRows] = useState<UpgradeTarget[]>([])
  const [selected, setSelected] = useState<UpgradeTarget[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [results, setResults] = useState<UpgradeResult[]>([])
  const show = async () => {
    setOpen(true); setLoading(true); setWarnings([]); setRows([]); setSelected([]); setResults([]); setImage('')
    try {
      const list = await api.UpgradeTargets(cluster.id)
      setRows(list.targets); setWarnings(list.warnings); setImage(list.targets[0]?.image ?? '')
    } catch (e) { setWarnings([errMsg(e)]) } finally { setLoading(false) }
  }
  const run = async () => {
    setBusy(true)
    try {
      setResults(await api.UpgradeImages(cluster.id, selected, image.trim()))
    } catch (e) { setWarnings([errMsg(e)]) } finally { setBusy(false) }
  }
  const close = () => {
    if (busy) return
    setOpen(false)
    if (results.length) refresh()
  }
  const failed = results.filter(r => r.error).length
  const same = results.filter(r => r.unchanged).length
  const done = results.length > 0
  return <>
    <Button icon={<ArrowUpOutlined />} onClick={show} disabled={loading}>升级 DataKit</Button>
    <Modal open={open} title={'升级 DataKit · ' + cluster.name} width={990} maskClosable={false} closable={!busy}
      onCancel={close} onOk={done ? close : run} okText={done ? '完成' : '升级所选实例（' + selected.length + '）'}
      cancelButtonProps={{ disabled: busy, hidden: done }} confirmLoading={busy}
      okButtonProps={{ disabled: !done && (!selected.length || !image.trim() || loading) }}>
      <Space direction="vertical" style={{ width: '100%' }} size={14}>
        <div>
          <Typography.Text strong>目标镜像地址</Typography.Text>
          <Input value={image} disabled={busy || loading || done} style={{ marginTop: 6 }}
            placeholder="例如 pubrepo.guance.com/datakit/datakit:2.21.0" onChange={e => setImage(e.target.value)} />
        </div>
        {warnings.map(w => <Alert key={w} showIcon type="warning" message={w} />)}
        {done ? <Alert showIcon type={failed ? 'warning' : 'success'}
          message={`已更新镜像 ${results.length - failed - same} 个，镜像相同 ${same} 个，失败 ${failed} 个`}
          description="镜像更新后由 Kubernetes 按工作负载策略发布，请检查 Pod 就绪状态。" />
          : <Typography.Text type="secondary">所选工作负载将统一使用上方镜像。当前版本可以不同，镜像相同的实例会跳过。</Typography.Text>}
        <Table<UpgradeTarget> size="small" rowKey={key} dataSource={done ? results.map(r => r.target) : rows}
          loading={loading} pagination={false} scroll={{ y: 380 }} locale={{ emptyText: '未找到 DataKit DaemonSet 或 Deployment' }}
          rowSelection={done ? undefined : { selectedRowKeys: selected.map(key), onChange: (_, list) => setSelected(list), getCheckboxProps: () => ({ disabled: busy }) }}
          columns={[
            { title: '命名空间', dataIndex: 'namespace', width: 145 },
            { title: '工作负载', render: (_, r) => <div>{r.kind} / {r.name}<br /><Typography.Text type="secondary">{r.container}</Typography.Text>
              {r.manual && <Tag color="orange">需手动发布</Tag>}</div> },
            { title: done ? '操作前镜像' : '当前镜像', dataIndex: 'image', width: '40%' },
            ...(done ? [{ title: '结果', render: (_: unknown, _r: UpgradeTarget, i: number) => {
              const result = results[i]
              return result.error ? <Typography.Text type="danger">{result.error}</Typography.Text> : result.unchanged ? '已跳过' : '已更新'
            } }] : []),
          ]} />
      </Space>
    </Modal>
  </>
}
