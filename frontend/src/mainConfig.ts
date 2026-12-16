import { stringify } from 'smol-toml'
import { deepEqual } from './collectors/patch'
import { parseDoc, type Field, type FieldType } from './collectors/schema'

// Field names and units follow DataKit's MainConfSample and internal/config.Config.
const fields: Field[] = []
function section(group: string, prefix: string, rows: [string, FieldType, string, string][]) {
  for (const [key, type, label, help] of rows) fields.push({ group, path: prefix + key, type, label, help })
}
section('数据上报', 'dataway.', [
  ['urls','list','DataWay 地址','填写带工作空间 token 的完整上报地址，建议只配置一个。'],
  ['http_proxy','string','HTTP 代理','通过代理上报时填写代理 URL。'],
  ['timeout_v2','string','请求超时','一次 DataWay HTTP 请求的超时时间，例如 30s。'],
  ['max_retry_count','number','最大尝试次数','非 4xx 请求失败时的最大尝试次数，范围为 1 到 10。'],
  ['retry_delay','string','重试间隔','两次上报尝试之间的等待时间，例如 1s。'],
  ['max_raw_body_size','number','上报包大小','压缩前单个请求体的最大字节数。'],
  ['compression','string','压缩算法','上报数据支持 gzip 或 zstd。'],
  ['wal.max_capacity_gb','number','磁盘缓存容量','每种数据类别的 WAL 磁盘容量，单位 GB。'],
])
section('采集与标签', '', [
  ['default_enabled_inputs','list','默认开启的采集器','输入采集器名称后按回车添加，例如 cpu 或 mem。'],
  ['global_host_tags','kv','全局主机标签','给采集数据补充标签。已有同名标签时保留原值。'],
  ['environments','kv','环境变量','设置 DataKit 运行使用的环境变量，例如 ENV_HOSTNAME。'],
  ['measurement_version','string','指标集版本','支持 v1 和 v2。填写后优先于支持此选项的采集器配置。'],
])
section('HTTP 服务', 'http_api.', [
  ['listen','string','监听地址','填写地址和端口，例如 localhost:9529。监听 0.0.0.0 时接受各网卡上的连接。'],
  ['listen_socket','string','Unix 套接字','通过 Unix 套接字提供 HTTP 服务时使用的文件路径。'],
  ['public_apis','list','开放的 API','只开放列出的 API，空列表表示全部开放。'],
  ['allowed_cors_origins','list','跨域来源','允许浏览器跨域访问的来源，空列表表示允许所有来源。'],
  ['rum_app_id_white_list','list','RUM 应用 ID','只接收列表内应用的 RUM 请求，空列表表示接受所有应用。'],
  ['rum_origin_ip_header','string','客户端 IP 请求头','从此 HTTP 请求头读取 RUM 请求的客户端 IP。'],
  ['request_rate_limit','number','请求速率限制','每秒允许的请求数（QPS）。'],
  ['http_read_timeout','string','读取超时','读取请求体的最长时间，例如 30s。'],
  ['http_write_timeout','string','写入超时','写出响应的最长时间，例如 30s。'],
  ['tls.cert','string','TLS 证书','启用 HTTPS 时填写主机上的证书文件路径。'],
  ['tls.privkey','string','TLS 私钥','填写与证书匹配的私钥文件路径。'],
])
section('运行日志', 'logging.', [
  ['level','string','日志级别','使用 info 记录运行信息，debug 可输出调试细节。'],
  ['log','string','运行日志','DataKit 运行日志的文件路径。'],
  ['error_log','string','错误日志','DataKit 错误日志的文件路径。'],
  ['gin_log','string','访问日志','HTTP 服务访问日志的文件路径。'],
  ['rotate','number','轮转大小','单个日志文件达到此大小时轮转，单位 MB。'],
  ['rotate_backups','number','备份数量','每个日志文件最多保留的轮转备份数。'],
])
section('选举', 'election.', [
  ['enable','bool','开启选举','协调多个 DataKit，让当选实例执行支持选举的采集任务。'],
  ['namespace','string','选举空间','同一工作空间内，使用此名称区分独立的选举组。'],
  ['enable_namespace_tag','bool','附加选举空间标签','为数据附加 election_namespace 标签。'],
  ['tags','kv','选举标签','为远程采集的数据附加标签，例如 MySQL 指标。'],
])
section('队列与资源', '', [
  ['io.max_cache_count','number','批次点数','内存中缓存的数据点达到此数量时触发上报。'],
  ['io.flush_interval','string','刷新间隔','即使未达到批次点数，也按此间隔刷新数据，例如 10s。'],
  ['io.flush_workers','number','刷新并发数','并发刷新数据的工作线程数。设为 0 时由 DataKit 根据 CPU 核数决定。'],
  ['resource_limit.enable','bool','启用资源限制','在支持的主机上限制 DataKit 的资源用量。'],
  ['resource_limit.cpu_cores','number','CPU 核数上限','以 CPU 核为单位，支持小数。'],
  ['resource_limit.mem_max_mb','number','内存上限','DataKit 的内存用量上限，单位 MB。'],
  ['ulimit','number','打开文件数上限','设置 Linux 主机上 DataKit 进程可打开的最大文件数。'],
])
section('诊断与管理', '', [
  ['enable_pprof','bool','开启性能分析','提供 pprof 接口，供分析运行中的 DataKit。'],
  ['pprof_listen','string','性能分析监听地址','pprof 服务绑定的主机地址和端口。'],
  ['dca.enable','bool','开启 DCA','允许 DataKit 连接 DCA 管理服务。'],
  ['dca.websocket_server','string','DCA 地址','用于连接 DCA 的 WebSocket 地址。'],
  ['recorder.enabled','bool','录制采集数据','将采集到的数据点录制到本机，供排查问题。'],
  ['recorder.duration','string','录制时长','持续录制的时间，例如 30m。'],
  ['recorder.inputs','list','录制采集器','仅录制指定采集器，空列表表示全部。'],
  ['recorder.category','list','录制数据类别','仅录制指定类别的数据，例如 logging。'],
])
section('数据处理', '', [
  ['pipeline.ipdb_type','string','IP 地址库','Pipeline 解析 IP 时使用的地址库，支持 iploc 和 geolite2。'],
  ['pipeline.remote_pull_interval','string','脚本同步间隔','从远端同步 Pipeline 脚本的时间间隔。'],
  ['pipeline.refer_table_url','string','映射表地址','提供 Pipeline 映射表的远程 HTTP 地址。'],
  ['pipeline.refer_table_pull_interval','string','映射表同步间隔','定期从远端更新映射表的时间间隔。'],
  ['aggregator.use_local_config','bool','使用本地聚合规则','开启后读取本机规则，关闭后从 DataWay 拉取规则。'],
  ['aggregator.local_config_dir','string','聚合规则目录','存放指标聚合和尾部采样规则的主机目录。'],
])
section('数据上报', 'dataway.', [
  ['max_idle_conns','number','空闲连接数','上报客户端允许保留的最大空闲 TCP 连接数。'],
  ['idle_timeout','string','空闲连接时长','空闲连接可保留的时间，例如 90s。'],
  ['enable_httptrace','bool','HTTP 跟踪指标','记录上报请求在连接、DNS 和 TLS 等阶段的指标。'],
  ['content_encoding','string','数据编码','v1 使用行协议，v2 使用 Protobuf。'],
  ['gzip','bool','旧版 gzip 开关','未设置 compression 时使用此开关。'],
  ['payload_obfuscation','string','载荷混淆','使用 gzip 压缩时可配置 gzip-caesar-v1，留空关闭。'],
  ['global_customer_keys','list','分流字段','从数据点提取这些键以构造分流请求头。'],
  ['enable_sinker','bool','开启数据分流','在上报请求中使用 Sinker 分流。'],
  ['ntp.enable','bool','启用时间同步','使用 DataWay 的时间校正数据点时间。'],
  ['ntp.interval','string','时间同步周期','向 DataWay 校时的间隔，最短 1m。'],
  ['ntp.diff','string','时间偏差阈值','偏差达到此值时调整数据点时间，最小 5s。'],
])
section('HTTP 服务', 'http_api.', [
  ['disable_404page','bool','隐藏 404 页面','隐藏默认 404 页面中的 DataKit 信息。'],
  ['http_read_head_timeout','string','请求头超时','读取客户端请求头的最长时间。'],
  ['http_idle_timeout','string','空闲超时','等待同一连接下一个请求的最长时间。'],
  ['request_rate_limit_ttl','string','限流记录保留时间','保留客户端限流状态的时间。'],
  ['request_rate_limit_burst','number','限流突发量','允许突发请求消费的令牌数量。'],
])
section('运行日志', 'logging.', [
  ['disable_color','bool','禁用日志颜色','关闭日志输出中的颜色标记。'],
])
section('选举', 'election.', [
  ['operator_url','string','Operator 地址','启动时尝试连接此地址提供的选举服务。'],
  ['node_whitelist','list','节点白名单','限制参与选举的节点，空列表关闭白名单。'],
])
section('队列与资源', '', [
  ['io.feed_chan_size','number','采集队列大小','设置数据进入 IO 模块时的队列大小。'],
  ['io.global_blocking','bool','队列满时阻塞','开启后生产者等待队列腾出空间。'],
  ['io.auto_timestamp_correction','bool','自动校正时间戳','由 IO 模块自动校正数据点时间。'],
  ['resource_limit.path','string','cgroup 路径','Linux 主机用于限制资源的 cgroup 路径。'],
  ['point_pool.enable','bool','复用数据点','启用对象池以复用数据点占用的内存。'],
  ['point_pool.reserved_capacity','number','对象池预留容量','为数据点对象池预留的容量。'],
])
section('诊断与管理', '', [
  ['datakit_user','string','运行用户标识','记录运行 DataKit 的用户名，主要用于审计。'],
  ['recorder.encoding','string','录制编码','指定录制数据点的编码格式。'],
  ['git_repos.pull_interval','string','Git 拉取间隔','从配置仓库拉取更新的间隔。'],
  ['remote_job.enable','bool','开启远程任务','允许 DataKit 执行远程下发的任务。'],
  ['remote_job.interval','string','任务检查间隔','检查远程任务的时间间隔。'],
  ['remote_job.java_home','string','Java 安装目录','执行需要 Java 的远程任务时使用的 JAVA_HOME。'],
])
section('数据处理', '', [
  ['pipeline.enable_grok_fast_path','bool','优化 Grok 匹配','启用 Grok 快速匹配路径。'],
  ['pipeline.use_sqlite','bool','使用 SQLite','将映射表存入 SQLite，以降低内存占用。'],
  ['pipeline.sqlite_mem_mode','bool','SQLite 内存模式','在内存中保存 SQLite 映射表。'],
  ['pipeline.disable_append_run_info','bool','关闭运行信息','停止向结果附加 Pipeline 运行信息。'],
  ['pipeline.jit.enabled','bool','开启 JIT','在支持的 Linux 主机上启用 Pipeline 即时编译。'],
  ['pipeline.jit.runtime_path','string','JIT 运行库','主机上 JIT 动态库的路径。'],
  ['pipeline.jit.max_cached_programs','number','JIT 缓存数','可缓存的已编译程序数量上限。'],
  ['pipeline.offload.receiver','string','卸载接收器','指定接收数据处理任务的接收器类型。'],
  ['pipeline.offload.addresses','list','卸载地址','将处理任务发送到这些下游地址。'],
  ['aggregator.local_metric_config_file','string','指标聚合规则文件','本地规则目录中的指标聚合文件名。'],
  ['aggregator.local_tail_sampling_config_file','string','尾部采样规则文件','本地规则目录中的尾部采样文件名。'],
])
export const mainFields = fields

// Keep the surrounding file intact for ordinary assignments, including multiline arrays.
// Verify edits against the parsed document before accepting a text replacement.
export function editMain(text: string, path: string | string[], value: unknown): string {
  const { doc } = parseDoc(text)
  if (!doc) throw new Error('请先修复 TOML 语法')
  const keys = Array.isArray(path) ? [...path] : path.split('.')
  const key = keys.pop()!
  let table = doc
  for (const k of keys) {
    if (table[k] === undefined) table[k] = {}
    if (!table[k] || typeof table[k] !== 'object' || Array.isArray(table[k])) throw new Error('配置结构与表单不匹配，请使用 TOML 编辑')
    table = table[k]
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const old = table[key] ?? {}
    const next = value as Record<string, unknown>
    if (Object.keys(old).length || Object.keys(next).length) {
      let result = text
      for (const child of new Set([...Object.keys(old), ...Object.keys(next)])) {
        if (!deepEqual(old[child], next[child])) result = editMain(result, [...keys, key, child], next[child])
      }
      return result
    }
  }
  if (value === undefined) delete table[key]
  else table[key] = value
  const target = keys.join('.')
  const lines = text.split(/\r?\n/)
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const assignment = value === undefined ? '' : stringify({ [key]: value }).trimEnd()
  let section = '', start = target ? -1 : 0
  for (let i = 0; i <= lines.length; i++) {
    const h = /^\s*\[(\[?)([^\]]+)\]/.exec(lines[i] ?? '')
    if (h || i === lines.length) {
      if (section === target) {
        for (let n = start; n < i; n++) {
          const match = /^(\s*)([\w-]+)\s*=/.exec(lines[n])
          if (match?.[2] !== key) continue
          for (let end = n; end < i; end++) {
            if (!parseDoc(lines.slice(n, end + 1).join('\n')).doc) continue
            const replacement = assignment ? [match[1] + assignment] : []
            const suffix = /([ \t]+#.*)$/.exec(lines[end])?.[1]
            if (suffix && replacement.length) replacement[0] += suffix
            const candidate = [...lines.slice(0,n), ...replacement, ...lines.slice(end+1)].join(newline)
            if (deepEqual(parseDoc(candidate).doc, doc)) return candidate
            break
          }
          break
        }
        if (assignment) {
          const candidate = [...lines.slice(0,start), assignment, ...lines.slice(start)].join(newline)
          if (deepEqual(parseDoc(candidate).doc, doc)) return candidate
        }
      }
      section = h?.[1] ? '[]' : h?.[2]?.trim() ?? ''
      start = i + 1
    }
  }
  if (target && assignment) {
    const candidate = text + newline + '[' + target + ']' + newline + assignment + newline
    if (deepEqual(parseDoc(candidate).doc, doc)) return candidate
  }
  return stringify(doc) + newline
}
