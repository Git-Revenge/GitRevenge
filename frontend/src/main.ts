import { mount } from 'svelte'
import './style.css'
import App from './App.svelte'
import { suppressNativeMenu } from './lib/nativeMenu'
import { guardLinks } from './lib/linkGuard'
import { openInBrowser } from './lib/native'

suppressNativeMenu(window)
guardLinks(window, openInBrowser)

const app = mount(App, { target: document.getElementById('app')! })

export default app
