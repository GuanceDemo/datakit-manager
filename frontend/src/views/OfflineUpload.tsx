import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Progress, Space, Typography } from 'antd'
import { UploadOutlined } from '@ant-design/icons'
import { api, errMsg } from '../api'

export type CheckedPackage = { id: string; version: string; arch: string; files: string[] }

function encode(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(blob)
  })
}

const architectures: Record<string, string> = {
  x86_64: 'amd64', aarch64: 'arm64', i386: '386', i686: '386', armv7l: 'arm', armv6l: 'arm',
}

export function OfflineUpload({ host, arch, checked, onChange }: {
  host: string; arch?: string; checked?: CheckedPackage; onChange: (value?: CheckedPackage) => void
}) {
  const target = arch && (architectures[arch] ?? arch)
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState('')
  const active = useRef(true)
  const pending = useRef('')
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (pending.current) void api.DiscardOfflineUpload(pending.current).catch(() => {})
      pending.current = ''
    }
  }, [host])
  const upload = async (files: File[]) => {
    if (!files.length) return
    onChange(undefined); setError('')
    const total = files.reduce((n, file) => n + file.size, 0)
    if (files.some(f => !f.size) || total > 1024 ** 3 || ![1, 3, 4].includes(files.length)) {
      setError('请选择一个压缩包或 3～4 个非空安装文件，总大小不超过 1 GiB。')
      return
    }
    setProgress(0)
    let id = ''
    try {
      id = await api.BeginOfflineUpload(host)
      if (!active.current) return void api.DiscardOfflineUpload(id).catch(() => {})
      pending.current = id
      let sent = 0
      const step = 2 * 1024 * 1024
      for (const file of files) {
        for (let offset = 0; offset < file.size; offset += step) {
          if (pending.current !== id) return
          const chunk = file.slice(offset, offset + step)
          await api.OfflineChunk(id, file.name, offset, await encode(chunk))
          sent += chunk.size
          setProgress(Math.floor(sent * 100 / total))
        }
      }
      const pkg = await api.CheckOfflineUpload(id)
      if (target && target !== pkg.arch) throw new Error(`离线包架构 ${pkg.arch} 与目标主机 ${target} 不匹配，请重新选择。`)
      if (pending.current === id) onChange({ id, ...pkg })
    } catch (e) {
      if (!id || pending.current === id) setError(errMsg(e))
      if (id) void api.DiscardOfflineUpload(id).catch(() => {})
    } finally {
      pending.current = ''
      setProgress(undefined)
    }
  }
  return <Space direction="vertical" style={{ width: '100%' }}>
    {target && <Typography.Text strong>目标主机架构 · linux-{target}</Typography.Text>}
    <Typography.Text>从 <Typography.Link href="https://docs.guance.com/datakit/datakit-offline-install/" target="_blank">官网离线安装页</Typography.Link> 下载与目标主机架构一致的 Linux 文件，一次选中以下文件，或上传包含这些文件的 ZIP / tar.gz 包。</Typography.Text>
    <ul style={{ margin: 0 }}>
      <li>installer-linux-架构</li>
      <li>datakit-linux-架构-版本.tar.gz（也支持 datakit_lite）</li>
      <li>data.tar.gz</li>
      <li>dk_upgrader-linux-架构-版本.tar.gz（可选）</li>
    </ul>
    <Typography.Text type="secondary">文件需放在压缩包根目录或同一个一级子目录。仅检查结构与架构，请使用可信来源的安装包。</Typography.Text>
    <input hidden ref={input} type="file" multiple onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void upload(files) }} />
    <Button icon={<UploadOutlined />} disabled={progress !== undefined} onClick={() => input.current?.click()}>{checked ? '重新选择文件' : '选择离线安装包'}</Button>
    {progress !== undefined && <><Progress percent={progress} status="active" /><div>{progress === 100 ? '正在校验安装文件…' : '正在上传到 DataKit Manager…'}</div></>}
    {error && <Alert type="error" showIcon message={error} />}
    {checked && <Alert type="success" showIcon message={`结构校验通过 · DataKit ${checked.version} · linux-${checked.arch}`} description={checked.files.join('、')} />}
  </Space>
}
