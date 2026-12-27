import {formatHelp} from './cli-ui.js'

const english = {
  "运行中  ": "Running  ",
  "正在启动或停止": "Starting or stopping",
  "已停止": "Stopped",
  "数据目录  ": "Data directory  ",
  "工作目录  ": "Working directory  ",
  "暂无后台日志": "No background logs yet",
  "后台启动失败，请检查端口 ": "Start failed. Check port ",
  " 是否已占用，或运行 buildify-agent-console logs --data-dir ": " or run buildify-agent-console logs --data-dir ",
  "未知命令，请运行 buildify-agent-console --help": "Unknown command. Run buildify-agent-console --help",
  "服务已停止": "Service stopped",
  "服务未运行": "Service is not running",
  "端口应为 1 到 65535 的整数": "Port must be an integer from 1 to 65535",
  "监听地址无效，请使用 127.0.0.1、0.0.0.0 或本机 IP": "Invalid listen address. Use 127.0.0.1, 0.0.0.0, or a local IP",
  "工作目录不可用，请指定 --cwd": "Invalid working directory. Specify --cwd",
  "服务已运行，请用 restart 修改启动参数": "Already running. Use restart to change settings",
  "管理服务  buildify-agent-console status": "Manage  buildify-agent-console status",
  "首次使用请打开上方地址，创建管理员账号。": "Open the URL above to create the administrator account.",
  "服务状态文件无效": "Invalid service state file",
  "服务正在启动或关闭，请稍后重试": "Service starting or stopping. Try again later.",
  "服务未在 12 秒内退出，请查看日志": "Service did not exit within 12 seconds. Check logs.",
  "此数据目录已有运行实例": "Another instance is using this data directory",
  "Agent Console 已停止": "Agent Console stopped",
  "端口 ": "Port ",
  " 已占用，请使用 --port 指定其他端口": " is busy. Specify another port with --port"
}

const isEnglish = () => /^en(-|$)/i.test(process.env.AGENT_STUDIO_LANG)
const helpChinese = () => /^zh(-|$)/i.test(process.env.AGENT_STUDIO_LANG||'')
export const cliText = text => isEnglish() && Object.hasOwn(english,text) ? english[text] : text
export const cliChinese = () => !isEnglish()
export const help = version => formatHelp({chinese:helpChinese(),version})
