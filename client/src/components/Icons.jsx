// Single export point for every icon and logo in the app.
// Interface icons: Lucide (one stroke family). Provider logos: LobeHub static SVGs (MIT), inlined so mono
// logos follow the theme through currentColor.
import {
  AppWindow, ArrowRight, ArrowUp, BookOpen, Calculator, Check, ChevronDown, ChevronRight, CircleAlert, CircleX, Clock, Copy, Globe,
  Info, KeyRound, Keyboard, LoaderCircle, Monitor, Moon, MousePointerClick, PanelLeft, Plus, RefreshCw, RotateCcw, ScanText, Search,
  Square, Sun, Trash2, Undo2, Wrench, X, SpellCheck, Regex, Thermometer, Languages, Mail, Code, Lightbulb, Landmark, Shuffle,
  Settings, Server, ExternalLink, Upload, Link, Puzzle, Pencil, ShieldCheck,
  Image, Clapperboard, AudioLines, Box, Download, ImagePlus, MessageSquare, Wand, Paperclip, FileText, ImageOff,
} from 'lucide-react'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw'
import anthropic from '@lobehub/icons-static-svg/icons/anthropic.svg?raw'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?raw'
import xai from '@lobehub/icons-static-svg/icons/xai.svg?raw'
import groq from '@lobehub/icons-static-svg/icons/groq.svg?raw'
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg?raw'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?raw'
import openrouter from '@lobehub/icons-static-svg/icons/openrouter.svg?raw'
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg?raw'
import together from '@lobehub/icons-static-svg/icons/together-color.svg?raw'
import fireworks from '@lobehub/icons-static-svg/icons/fireworks-color.svg?raw'
import cerebras from '@lobehub/icons-static-svg/icons/cerebras-color.svg?raw'
import perplexity from '@lobehub/icons-static-svg/icons/perplexity-color.svg?raw'
import stability from '@lobehub/icons-static-svg/icons/stability-color.svg?raw'
import bfl from '@lobehub/icons-static-svg/icons/bfl.svg?raw'
import fal from '@lobehub/icons-static-svg/icons/fal-color.svg?raw'
import replicate from '@lobehub/icons-static-svg/icons/replicate.svg?raw'
import elevenlabs from '@lobehub/icons-static-svg/icons/elevenlabs.svg?raw'
import runway from '@lobehub/icons-static-svg/icons/runway.svg?raw'
import meshy from '@lobehub/icons-static-svg/icons/meshy-color.svg?raw'
import tripo from '@lobehub/icons-static-svg/icons/tripo-color.svg?raw'

const lucide = (Icon, size = 18) => (props) => <Icon size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" {...props} />

export const PlusIcon = lucide(Plus)
export const SendIcon = lucide(ArrowUp)
export const TrashIcon = lucide(Trash2, 16)
export const MenuIcon = lucide(PanelLeft)
export const CloseIcon = lucide(X)
export const RetryIcon = lucide(RotateCcw, 16)
export const CopyIcon = lucide(Copy, 16)
export const CheckIcon = lucide(Check, 16)
export const ArrowIcon = lucide(ArrowRight, 16)
export const ChevronIcon = lucide(ChevronDown, 16)
export const SearchIcon = lucide(Search, 16)
export const RefreshIcon = lucide(RefreshCw, 16)
export const KeyIcon = lucide(KeyRound, 16)
export const AlertIcon = lucide(CircleAlert, 16)
export const SpinnerIcon = lucide(LoaderCircle, 16)
export const SunIcon = lucide(Sun, 16)
export const MoonIcon = lucide(Moon, 16)
export const MonitorIcon = lucide(Monitor, 16)
export const StopIcon = (props) => <Square size={14} strokeWidth={0} fill="currentColor" aria-hidden="true" focusable="false" {...props} />
export const ToolsIcon = lucide(Wrench, 16)
export const FailIcon = lucide(CircleX, 16)
export const InfoIcon = lucide(Info, 14)
export const ExpandIcon = lucide(ChevronRight, 14)

export const ShuffleIcon = lucide(Shuffle, 14)
export const SettingsIcon = lucide(Settings, 18)
export const ServerIcon = lucide(Server, 16)
export const ExternalIcon = lucide(ExternalLink, 13)
export const UploadIcon = lucide(Upload, 16)
export const LinkIcon = lucide(Link, 16)
export const PluginIcon = lucide(Puzzle, 16)
export const EditIcon = lucide(Pencil, 15)
export const ShieldIcon = lucide(ShieldCheck, 16)
export const SkillIcon = lucide(BookOpen, 16)
export const ImageIcon = lucide(Image, 16)
export const VideoIcon = lucide(Clapperboard, 16)
export const AudioIcon = lucide(AudioLines, 16)
export const ModelIcon = lucide(Box, 16)
export const DownloadIcon = lucide(Download, 15)
export const AddImageIcon = lucide(ImagePlus, 16)
export const ChatIcon = lucide(MessageSquare, 18)
export const CreateIcon = lucide(Wand, 18)
export const AttachIcon = lucide(Paperclip, 16)
export const FileIcon = lucide(FileText, 16)
export const ImageOffIcon = lucide(ImageOff, 16)

// One icon per starter suggestion (see suggestions.js).
const SUGGESTION_ICONS = {
  grammar: SpellCheck, regex: Regex, temperature: Thermometer, book: BookOpen, translate: Languages, mail: Mail,
  code: Code, idea: Lightbulb, clock: Clock, calculator: Calculator, landmark: Landmark, globe: Globe,
}
export const SuggestionIcon = ({ name }) => {
  const Icon = SUGGESTION_ICONS[name] ?? Lightbulb
  return <Icon size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
}

// One icon per agent tool.
const TOOL_ICONS = {
  get_datetime: Clock, calculate: Calculator, wikipedia_search: BookOpen, wikipedia_article: BookOpen,
  read_webpage: Globe, web_search: Search, browser_open: AppWindow, browser_read: ScanText,
  browser_click: MousePointerClick, browser_type: Keyboard, browser_press: Keyboard, browser_back: Undo2,
}
export const ToolIcon = ({ name }) => {
  const Icon = TOOL_ICONS[name] ?? Wrench
  return <Icon size={15} strokeWidth={1.75} aria-hidden="true" focusable="false" />
}

// Bundled, trusted SVG strings; titles removed because the provider name is always shown beside the logo.
const LOGOS = Object.fromEntries(
  Object.entries({ openai, anthropic, gemini, xai, groq, mistral, deepseek, openrouter, ollama, together, fireworks, cerebras, perplexity, stability, bfl, fal, replicate, elevenlabs, runway, meshy, tripo })
    .map(([id, svg]) => [id, svg.replace(/<title>.*?<\/title>/, '')]),
)

export const ProviderLogo = ({ id, size = 16 }) =>
  LOGOS[id] ? (
    <span className="provider-logo" style={{ fontSize: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGOS[id] }} />
  ) : id?.startsWith('custom') ? (
    <span className="provider-logo" style={{ fontSize: size }} aria-hidden="true"><Server size={size} strokeWidth={1.75} /></span>
  ) : (
    <span className="provider-logo provider-logo-fallback" style={{ fontSize: size }} aria-hidden="true" />
  )

// ShoaibNLP's own mark: a command slash and a spark (skills + intelligence). Tile follows the text colour.
export const AppLogo = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false" className="app-logo">
    <rect width="512" height="512" rx="112" fill="currentColor" />
    <line x1="112" y1="392" x2="190" y2="196" stroke="var(--logo-ink)" strokeWidth="80" strokeLinecap="round" />
    <path d="M340 70Q352 164 446 176Q352 188 340 282Q328 188 234 176Q328 164 340 70Z" fill="var(--logo-ink)" />
  </svg>
)
