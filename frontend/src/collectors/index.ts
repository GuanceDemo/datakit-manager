import catalog from '../../../internal/catalog/samples.json'
import { apacheToHostHealthcheck } from './apacheToHostHealthcheck'
import { hostChangeToPinpoint } from './hostChangeToPinpoint'
import { ploffloadToZipkin } from './ploffloadToZipkin'
import { instancesOf, parseDoc } from './schema'
import type { CollectorSchema, Field } from './schema'

const G = { conn: '连接', collect: '采集', object: '对象 / DBM', log: '日志', tls: 'TLS', tags: '标签' }

const interval = (def: string, group = G.collect): Field => ({ path: 'interval', label: '采集间隔', type: 'string', default: def, emit: true, group, placeholder: def })
const election = (): Field => ({
  path: 'election', label: '参与选举', type: 'bool', default: true, emit: true, group: G.collect,
  help: 'DaemonSet 部署下建议开启：只有当选的那个 DataKit 采集，避免每个节点都重复采集。',
})
const tags = (input: string): Field => ({ path: 'tags', label: '自定义标签', type: 'kv', group: G.tags, help: `写入 [inputs.${input}.tags]，会附加到该采集器的所有数据上。` })
const logFiles = (pipeline: string): Field[] => [
  { path: 'log.files', label: '日志文件', type: 'list', group: G.log, advanced: true, placeholder: '/var/log/xxx/*.log', help: '路径必须是 DataKit 容器内可见的路径（宿主机目录在 /rootfs 下）。' },
  { path: 'log.pipeline', label: 'Pipeline 脚本', type: 'string', group: G.log, advanced: true, placeholder: pipeline },
]
const measurementVersion = (): Field => ({ path: 'measurement_version', label: '指标集版本', type: 'select', options: ['v2', 'v1'], group: G.collect, advanced: true, help: 'v2 为新版指标集命名；旧视图/监控器依赖旧名称时选 v1。留空使用 DataKit 默认值。' })
const tlsSkip = (): Field => ({ path: 'insecure_skip_verify', label: '跳过证书校验', type: 'bool', default: false, group: G.tls, advanced: true })

export const schemas: CollectorSchema[] = [
  {
    id: 'mysql', input: 'mysql', title: 'MySQL', file: 'mysql', desc: '指标、慢查询、对象与 DBM 数据',
    note: '需要先在 MySQL 中创建监控账号并授权（PROCESS、REPLICATION CLIENT、performance_schema 只读）。',
    fields: [
      { path: 'host', label: '主机', type: 'string', default: 'localhost', required: true, group: G.conn, placeholder: 'mysql.default.svc 或 IP' },
      { path: 'port', label: '端口', type: 'number', default: 3306, emit: true, group: G.conn },
      { path: 'user', label: '用户名', type: 'string', default: 'datakit', required: true, group: G.conn },
      { path: 'pass', label: '密码', type: 'password', default: '', group: G.conn },
      { path: 'connect_timeout', label: '连接超时', type: 'string', group: G.conn, advanced: true, placeholder: '10s' },
      { path: 'charset', label: '字符集', type: 'string', group: G.conn, advanced: true, placeholder: 'utf8' },
      interval('10s'), election(),
      { path: 'innodb', label: '采集 InnoDB 指标', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'replication', label: '采集主从复制指标', type: 'bool', default: false, group: G.collect },
      { path: 'group_replication', label: '采集组复制指标', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'tables', label: '限定库（table_schema）', type: 'list', group: G.collect, advanced: true, help: '留空采集全部' },
      { path: 'users', label: '限定用户', type: 'list', group: G.collect, advanced: true },
      { path: 'metric_exclude_list', label: '排除指标集', type: 'list', group: G.collect, advanced: true, placeholder: 'mysql_schema' },
      measurementVersion(),
      { path: 'dbm', label: '开启 DBM（数据库性能监控）', type: 'bool', default: false, group: G.object, help: '需要开启 performance_schema 并额外授权。' },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      { path: 'object.interval', label: '对象采集间隔', type: 'string', group: G.object, advanced: true, placeholder: '600s' },
      ...logFiles('mysql.p'), tags('mysql'),
    ],
  },
  {
    id: 'redis', input: 'redis', title: 'Redis', file: 'redis', desc: '指标、慢日志、大 Key / 热 Key',
    fields: [
      { path: 'host', label: '主机', type: 'string', default: 'localhost', required: true, group: G.conn },
      { path: 'port', label: '端口', type: 'number', default: 6379, emit: true, group: G.conn },
      { path: 'username', label: '用户名', type: 'string', group: G.conn, help: 'Redis 6+ ACL 用户，可留空' },
      { path: 'password', label: '密码', type: 'password', group: G.conn },
      { path: 'connect_timeout', label: '连接超时', type: 'string', group: G.conn, advanced: true, placeholder: '10s' },
      interval('15s'), election(),
      { path: 'dbs', label: '采集的 DB 编号', type: 'numlist', default: [0], emit: true, group: G.collect },
      { path: 'slow_log', label: '采集慢日志', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'all_slow_log', label: '采集全部慢日志', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'slowlog_max_len', label: '慢日志条数上限', type: 'number', group: G.collect, advanced: true, placeholder: '128' },
      { path: 'latency_percentiles', label: '采集延迟分位数', type: 'bool', default: false, group: G.collect, advanced: true },
      measurementVersion(),
      { path: 'cluster.hosts', label: 'Cluster 节点', type: 'list', group: '集群 / 哨兵', advanced: true, placeholder: '10.0.0.1:6379', help: 'Redis Cluster 模式填写节点列表' },
      { path: 'master_slave.hosts', label: '主从节点', type: 'list', group: '集群 / 哨兵', advanced: true, placeholder: '10.0.0.1:6379' },
      { path: 'master_slave.sentinel.hosts', label: '哨兵节点', type: 'list', group: '集群 / 哨兵', advanced: true, placeholder: '10.0.0.1:26379' },
      { path: 'master_slave.sentinel.master_name', label: '哨兵 master 名称', type: 'string', group: '集群 / 哨兵', advanced: true },
      { path: 'master_slave.sentinel.password', label: '哨兵密码', type: 'password', group: '集群 / 哨兵', advanced: true },
      { path: 'hot_big_keys.enable', label: '扫描大 Key / 热 Key', type: 'bool', default: false, group: G.object, help: '会对 Redis 执行 SCAN，有一定开销。' },
      { path: 'hot_big_keys.top_n', label: 'Top N', type: 'number', group: G.object, advanced: true, placeholder: '10' },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      tlsSkip(), tags('redis'),
    ],
  },
  {
    id: 'kafka', input: 'kafka', title: 'Kafka', file: 'kafka', desc: '通过 Jolokia 采集 Broker JMX 指标',
    note: 'Kafka 进程需要先挂载 Jolokia agent（-javaagent:jolokia-jvm-agent.jar=port=8080,host=*）。',
    fields: [
      { path: 'urls', label: 'Jolokia 地址', type: 'list', default: ['http://localhost:8080/jolokia'], required: true, group: G.conn, placeholder: 'http://kafka-0.kafka:8080/jolokia' },
      { path: 'username', label: '用户名', type: 'string', group: G.conn },
      { path: 'password', label: '密码', type: 'password', group: G.conn },
      { path: 'response_timeout', label: '响应超时', type: 'string', group: G.conn, advanced: true, placeholder: '5s' },
      interval('60s'), election(),
      { path: 'enable_auto_collect', label: '自动发现并采集全部 Kafka MBean', type: 'bool', default: true, emit: true, group: G.collect, help: '关闭后需要在 TOML 里手工维护 [[inputs.kafka.metric]] 列表（可从官方示例载入）。' },
      { path: 'mbean_blacklist', label: 'MBean 黑名单', type: 'list', group: G.collect, advanced: true, placeholder: 'kafka.log:*' },
      tlsSkip(), ...logFiles('kafka.p'), tags('kafka'),
    ],
  },
  {
    id: 'postgresql', input: 'postgresql', title: 'PostgreSQL', file: 'postgresql', desc: '指标、对象与 DBM 数据',
    fields: [
      { path: 'address', label: '连接地址', type: 'string', default: 'postgres://datakit:PASSWORD@localhost/postgres?sslmode=disable', required: true, group: G.conn, help: 'postgres://用户[:密码]@主机[:端口]/库名?sslmode=disable' },
      { path: 'outputaddress', label: 'server 标签值', type: 'string', group: G.conn, advanced: true, help: '用于替代地址作为 server 标签' },
      { path: 'connect_timeout', label: '连接超时', type: 'string', group: G.conn, advanced: true, placeholder: '10s' },
      interval('10s'), election(),
      { path: 'databases', label: '只采集这些库', type: 'list', group: G.collect, advanced: true, help: '不能与“忽略的库”同时使用' },
      { path: 'ignored_databases', label: '忽略的库', type: 'list', group: G.collect, advanced: true },
      { path: 'collect_function_metrics', label: '采集函数指标', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'metric_exclude_list', label: '排除指标集', type: 'list', group: G.collect, advanced: true },
      measurementVersion(),
      { path: 'dbm', label: '开启 DBM（数据库性能监控）', type: 'bool', default: false, group: G.object, help: '需要 pg_stat_statements 扩展。' },
      { path: 'auto_discovery_database.enabled', label: '自动发现数据库', type: 'bool', default: false, group: G.object, advanced: true },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      ...logFiles('postgresql.p'), tags('postgresql'),
    ],
  },
  {
    id: 'elasticsearch', input: 'elasticsearch', title: 'Elasticsearch', file: 'elasticsearch', desc: '集群、节点与索引指标（含 OpenSearch）',
    fields: [
      { path: 'servers', label: '服务地址', type: 'list', default: ['http://localhost:9200'], required: true, group: G.conn, placeholder: 'http://es-master:9200' },
      { path: 'username', label: '用户名', type: 'string', group: G.conn },
      { path: 'password', label: '密码', type: 'password', group: G.conn },
      { path: 'http_timeout', label: 'HTTP 超时', type: 'string', group: G.conn, advanced: true, placeholder: '5s' },
      { path: 'distribution', label: '发行版', type: 'select', options: ['elasticsearch', 'opendistro', 'opensearch'], default: 'elasticsearch', emit: true, group: G.conn },
      interval('10s'), election(),
      { path: 'local', label: '只采集当前节点', type: 'bool', default: false, emit: true, group: G.collect, help: '关闭 = 采集集群内所有节点（远程采集时应关闭）。' },
      { path: 'cluster_health', label: '采集集群健康', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'cluster_health_level', label: '集群健康级别', type: 'select', options: ['cluster', 'indices'], group: G.collect, advanced: true },
      { path: 'cluster_stats', label: '采集集群统计', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'cluster_stats_only_from_master', label: '仅从 master 采集集群统计', type: 'bool', default: true, group: G.collect, advanced: true },
      { path: 'indices_include', label: '采集的索引', type: 'list', default: ['_all'], emit: true, group: G.collect },
      { path: 'indices_level', label: '索引级别', type: 'select', options: ['shards', 'cluster', 'indices'], group: G.collect, advanced: true },
      { path: 'node_stats', label: '节点统计项', type: 'list', group: G.collect, advanced: true, placeholder: 'jvm', help: '留空采集全部：indices/os/process/jvm/thread_pool/fs/transport/http/breaker' },
      { path: 'tls_open', label: '启用 TLS', type: 'bool', default: false, group: G.tls, advanced: true },
      tlsSkip(), ...logFiles('elasticsearch.p'), tags('elasticsearch'),
    ],
  },
  {
    id: 'mongodb', input: 'mongodb', title: 'MongoDB', file: 'mongodb', desc: '实例、副本集、库表指标',
    fields: [
      { path: 'connection_format', label: '连接协议', type: 'select', options: ['mongodb://', 'mongodb+srv://'], default: 'mongodb://', emit: true, group: G.conn },
      { path: 'host_port', label: '主机:端口', type: 'string', default: '127.0.0.1:27017', required: true, group: G.conn, help: '副本集可用逗号分隔多个地址' },
      { path: 'username', label: '用户名', type: 'string', default: 'datakit', emit: true, group: G.conn },
      { path: 'password', label: '密码', type: 'password', group: G.conn },
      { path: 'default_db', label: '认证库', type: 'string', group: G.conn, advanced: true, placeholder: 'admin' },
      { path: 'query_string', label: '连接参数', type: 'string', group: G.conn, advanced: true, placeholder: 'authSource=admin&authMechanism=SCRAM-SHA-256' },
      interval('10s'), election(),
      { path: 'gather_replica_set_stats', label: '采集副本集状态', type: 'bool', default: false, emit: true, group: G.collect },
      { path: 'gather_cluster_stats', label: '采集分片集群状态', type: 'bool', default: false, group: G.collect },
      { path: 'gather_per_db_stats', label: '采集每个库的统计', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'gather_per_col_stats', label: '采集每个集合的统计', type: 'bool', default: true, emit: true, group: G.collect },
      { path: 'col_stats_dbs', label: '集合统计限定库', type: 'list', group: G.collect, advanced: true },
      { path: 'gather_top_stat', label: '采集 top 统计', type: 'bool', default: true, group: G.collect, advanced: true },
      { path: 'dbm.enabled', label: '开启 DBM', type: 'bool', default: false, group: G.object },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      tlsSkip(), ...logFiles('mongod.p'), tags('mongodb'),
    ],
  },
  {
    id: 'nginx', input: 'nginx', title: 'Nginx', file: 'nginx', desc: 'stub_status / VTS / Nginx Plus 指标',
    note: 'Nginx 需要开启 http_stub_status_module 并暴露状态页。',
    fields: [
      { path: 'url', label: '状态页地址', type: 'string', default: 'http://localhost:80/basic_status', required: true, group: G.conn },
      { path: 'response_timeout', label: '响应超时', type: 'string', group: G.conn, advanced: true, placeholder: '20s' },
      interval('30s'), election(),
      { path: 'use_vts', label: '使用 VTS 模块', type: 'bool', default: false, emit: true, group: G.collect },
      { path: 'use_plus_api', label: '使用 Nginx Plus API', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'plus_api_url', label: 'Nginx Plus API 地址', type: 'string', group: G.collect, advanced: true, placeholder: 'http://localhost:8080/api/9' },
      tlsSkip(), ...logFiles('nginx.p'), tags('nginx'),
    ],
  },
  {
    id: 'rabbitmq', input: 'rabbitmq', title: 'RabbitMQ', file: 'rabbitmq', desc: '通过 management 插件采集',
    note: '需要启用 rabbitmq_management 插件，并使用带 monitoring 标签的账号。',
    fields: [
      { path: 'url', label: 'Management 地址', type: 'string', default: 'http://localhost:15672', required: true, group: G.conn },
      { path: 'username', label: '用户名', type: 'string', default: 'guest', required: true, group: G.conn },
      { path: 'password', label: '密码', type: 'password', default: 'guest', required: true, group: G.conn },
      interval('30s'), election(), tlsSkip(), ...logFiles('rabbitmq.p'), tags('rabbitmq'),
    ],
  },
  {
    id: 'sqlserver', input: 'sqlserver', title: 'SQL Server', file: 'sqlserver', desc: '指标、对象与 DBM 数据',
    fields: [
      { path: 'host', label: '主机[:端口]', type: 'string', default: '', required: true, group: G.conn, placeholder: '10.0.0.1:1433' },
      { path: 'user', label: '用户名', type: 'string', default: '', required: true, group: G.conn },
      { path: 'password', label: '密码', type: 'password', default: '', required: true, group: G.conn },
      { path: 'instance_name', label: '实例名', type: 'string', group: G.conn, advanced: true },
      { path: 'database', label: '数据库', type: 'string', default: 'master', emit: true, group: G.conn },
      { path: 'connection_parameters', label: '连接参数', type: 'string', group: G.conn, advanced: true, placeholder: 'encrypt=disable' },
      { path: 'connect_timeout', label: '连接超时', type: 'string', group: G.conn, advanced: true, placeholder: '30s' },
      { path: 'allow_tls10', label: '允许 TLS 1.0', type: 'bool', default: false, group: G.tls, advanced: true },
      interval('10s'), election(),
      { path: 'db_filter', label: '排除的库', type: 'list', group: G.collect, advanced: true },
      { path: 'metric_exclude_list', label: '排除指标集', type: 'list', group: G.collect, advanced: true },
      measurementVersion(),
      { path: 'dbm.enabled', label: '开启 DBM', type: 'bool', default: false, group: G.object },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      ...logFiles('sqlserver.p'), tags('sqlserver'),
    ],
  },
  {
    id: 'oracle', input: 'oracle', title: 'Oracle', file: 'oracle', desc: '表空间、会话、慢查询与 DBM 数据',
    fields: [
      { path: 'host', label: '主机', type: 'string', default: 'localhost', required: true, group: G.conn },
      { path: 'port', label: '端口', type: 'number', default: 1521, emit: true, group: G.conn },
      { path: 'user', label: '用户名', type: 'string', default: 'datakit', required: true, group: G.conn },
      { path: 'password', label: '密码', type: 'password', default: '', required: true, group: G.conn },
      { path: 'service', label: '服务名', type: 'string', default: 'XE', required: true, group: G.conn },
      { path: 'connect_timeout', label: '连接超时', type: 'string', group: G.conn, advanced: true, placeholder: '30s' },
      interval('10s'), election(),
      { path: 'slow_query_time', label: '慢查询阈值', type: 'string', group: G.collect, placeholder: '0s', help: '0s 表示不采集慢查询日志' },
      { path: 'metric_exclude_list', label: '排除指标集', type: 'list', group: G.collect, advanced: true },
      measurementVersion(),
      { path: 'dbm.enabled', label: '开启 DBM', type: 'bool', default: false, group: G.object },
      { path: 'object.enabled', label: '采集对象', type: 'bool', default: true, group: G.object, advanced: true },
      tags('oracle'),
    ],
  },
  {
    id: 'memcached', input: 'memcached', title: 'Memcached', file: 'memcached', desc: '运行状态指标',
    fields: [
      { path: 'servers', label: '服务地址', type: 'list', default: ['localhost:11211'], required: true, group: G.conn },
      interval('10s'), election(),
      { path: 'extra_stats', label: '额外统计', type: 'list', group: G.collect, advanced: true, placeholder: 'slabs', help: '可选 slabs / items' },
      tags('memcached'),
    ],
  },
  {
    id: 'emqx', input: 'prom', title: 'EMQX', file: 'emqx', desc: '采集 MQTT 连接、订阅、消息和报文指标',
    fields: [
      { path: 'urls', label: 'EMQX 指标地址', type: 'list', default: ['http://127.0.0.1:18083/api/v5/prometheus/stats'], required: true, group: G.conn, help: '填写 DataKit 能访问的完整指标 URL，每个节点一个地址。' },
      { path: 'source', label: '采集器别名（source）', type: 'string', default: 'emqx', emit: true, group: G.conn },
      { path: 'http_headers', label: 'HTTP 请求头', type: 'kv', group: G.conn, advanced: true },
      interval('30s'), election(),
      { path: 'keep_exist_metric_name', label: '保留原始指标名', type: 'bool', default: true, emit: true, group: G.collect },
      { ...tags('prom'), default: { job: 'emqx' }, emit: true },
    ],
  },
  {
    id: 'prom', input: 'prom', title: 'Prometheus Exporter', file: 'prom', desc: '抓取任意 Exporter 的 /metrics',
    note: '集群内 Pod 的指标更推荐用 KubernetesPrometheus 自动发现；这里适合固定地址的 Exporter。',
    fields: [
      { path: 'urls', label: 'Exporter 地址', type: 'list', default: ['http://127.0.0.1:9100/metrics'], required: true, group: G.conn },
      { path: 'source', label: '采集器别名（source）', type: 'string', default: 'prom', emit: true, group: G.conn, help: '用于在 DataKit monitor 中区分多个 prom 实例' },
      { path: 'timeout', label: '超时', type: 'string', group: G.conn, advanced: true, placeholder: '30s' },
      interval('30s'), election(),
      { path: 'measurement_name', label: '指标集名称', type: 'string', group: G.collect, help: '留空则按指标名第一个下划线切分' },
      { path: 'measurement_prefix', label: '指标集前缀', type: 'string', group: G.collect, advanced: true },
      { path: 'metric_types', label: '指标类型过滤', type: 'list', group: G.collect, advanced: true, placeholder: 'counter', help: 'counter / gauge / histogram / summary / untyped，留空为全部' },
      { path: 'metric_name_filter', label: '指标名白名单（正则）', type: 'list', group: G.collect, advanced: true },
      { path: 'metric_name_filter_ignore', label: '指标名黑名单（正则）', type: 'list', group: G.collect, advanced: true },
      { path: 'keep_exist_metric_name', label: '保留原始指标名', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'tags_ignore', label: '忽略的标签', type: 'list', group: G.collect, advanced: true },
      { path: 'auth.type', label: '认证方式', type: 'select', options: ['bearer_token'], group: G.tls, advanced: true },
      { path: 'auth.token', label: 'Token', type: 'password', group: G.tls, advanced: true },
      tlsSkip(), tags('prom'),
    ],
  },
  {
    id: 'logging', input: 'logging', title: '文件日志', file: 'logging', desc: '采集节点上的日志文件',
    note: 'DaemonSet 中宿主机根目录挂载在 /rootfs，采集节点文件请写 /rootfs/var/log/... 这样的路径。容器标准输出日志由 container 采集器负责，不需要在这里配置。',
    fields: [
      { path: 'logfiles', label: '日志文件', type: 'list', default: ['/rootfs/var/log/*.log'], required: true, group: G.conn, help: '支持 glob' },
      { path: 'ignore', label: '忽略的文件', type: 'list', group: G.conn, advanced: true },
      { path: 'source', label: '来源（source）', type: 'string', default: 'default', required: true, group: G.collect },
      { path: 'service', label: '服务名（service）', type: 'string', group: G.collect, help: '留空等于 source' },
      { path: 'pipeline', label: 'Pipeline 脚本', type: 'string', group: G.collect, help: '留空使用 <source>.p' },
      { path: 'storage_index', label: '存储索引', type: 'string', group: G.collect, advanced: true },
      { path: 'multiline_match', label: '多行匹配正则', type: 'string', group: G.collect, placeholder: '^\\d{4}-\\d{2}-\\d{2}', help: '匹配到的行视为一条新日志的开头' },
      { path: 'character_encoding', label: '字符编码', type: 'select', options: ['utf-8', 'utf-16le', 'gbk', 'gb18030'], group: G.collect, advanced: true },
      { path: 'from_beginning', label: '从文件开头读取', type: 'bool', default: false, group: G.collect, advanced: true },
      { path: 'ignore_status', label: '忽略的日志级别', type: 'list', group: G.collect, advanced: true, placeholder: 'debug' },
      { path: 'remove_ansi_escape_codes', label: '去除 ANSI 颜色码', type: 'bool', default: false, group: G.collect, advanced: true },
      tags('logging'),
    ],
  },
  ...[...apacheToHostHealthcheck, ...hostChangeToPinpoint, ...ploffloadToZipkin].map((schema) => {
    const { sample } = catalog[schema.id as keyof typeof catalog]
    return { ...schema, sample, single: !sample.includes('[[inputs.' + schema.input + ']]') }
  }),
]

export const schemaById = new Map(schemas.map((s) => [s.id, s]))
const schemaByInput = new Map<string, CollectorSchema>()
for (const s of schemas) {
  if (s.id === s.input || !schemaByInput.has(s.input)) schemaByInput.set(s.input, s)
}

/** Several catalog entries are presets of the same underlying input. */
export function schemaForFile(name: string, inputs: string[], content: string) {
  if (inputs.length === 2 && inputs.includes('doris') && inputs.includes('prom')) return schemaById.get('doris')
  if (inputs.length !== 1) return undefined
  const input = inputs[0]
  const base = schemaByInput.get(input)
  if (!['prom', 'statsd', 'external'].includes(input)) return base
  const rows = instancesOf(parseDoc(content).doc ?? {}, input)
  const preset = (row: Record<string, any>) => {
    const endpoints = Array.isArray(row.urls) && row.urls.length ? row.urls : [row.url]
    if (input === 'prom' && endpoints.some((url: unknown) =>
      typeof url === 'string' && /\/api\/v5\/prometheus\/stats(?:[?#]|$)/.test(url))) return 'emqx'
    if (input === 'prom' && !row.source && typeof row.url === 'string' && row.url.includes('kube-state-metrics')) return 'k8sextra'
    const key = input === 'external' ? row.name : row.source
    const id = key === 'flink' ? 'flinkv1' : key === 'statsd/cassandra' ? 'cassandra' : key
    return schemaById.get(id)?.input === input ? id : undefined
  }
  const ids = new Set(rows.map(preset))
  if (ids.size > 1) return base
  const [id] = ids
  const file = name.split('/').pop()?.replace(/(-\d+)?\.conf$/, '') ?? ''
  const candidate = schemaById.get(id || file)
  return candidate?.input === input ? candidate : base
}

/** Collectors that make no sense in a Linux K8s DaemonSet; hidden from the "add" gallery. */
export const hiddenInGallery = new Set(['demo', 'iis', 'winevent', 'w32time', 'windowsremote', 'winnetflow', 'awslambda', 'ebpftrace', 'ingestion_canary', 'ploffload', 'external'])
