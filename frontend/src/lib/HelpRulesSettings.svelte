<script lang="ts">
  // Settings › This repository › AI tools (#1370): the rules the graph's help mark reads commits
  // by. Git Revenge's own come first, with what they match, then the ones git config adds. Each
  // row names its git config key, and every change is written to this repository's config: a
  // global rule is read, and changed by hand. Nothing here changes a commit.
  import { HelpSettings, RemoveHelpRule, SetHelpRule, SetHelpRuleOff } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import type * as aihelp from '../../bindings/github.com/git-revenge/gitrevenge/internal/aihelp/models.js'
  import { errorText } from './errors'
  import { addsTo, matchesOf, ruleDraft, ruleFromDraft, type RuleDraft } from './graph/help'

  let { repo, repoName = 'this repository' }: { repo: string; repoName?: string } = $props()

  let data = $state<app.HelpSettings | null>(null)
  let error = $state('')
  /** The rule being written: a tool's name ('' for a new one) and what the form holds. */
  let editing = $state<{ tool: string; draft: RuleDraft; builtIn: boolean } | null>(null)
  let busy = $state(false)
  const empty: aihelp.Rule = { tool: '', maker: '', emails: [], names: [], keys: [], suffixes: [], off: false, scope: '', changed: '' }

  function take(got: app.HelpSettings) {
    data = { ...got, rules: got.rules ?? [], keys: got.keys ?? [] }
  }

  async function load() {
    if (!repo) return
    try {
      take(await HelpSettings(repo))
      error = ''
    } catch (e) {
      error = errorText(e)
    }
  }
  $effect(() => {
    void repo
    void load()
  })

  async function change(run: () => Promise<app.HelpSettings>): Promise<boolean> {
    busy = true
    try {
      take(await run())
      error = ''
      return true
    } catch (e) {
      error = errorText(e)
      return false
    } finally {
      busy = false
    }
  }

  function edit(r: app.HelpRule | null) {
    error = ''
    if (!r) editing = { tool: '', draft: ruleDraft(null), builtIn: false }
    else editing = { tool: r.tool, draft: ruleDraft(r.builtIn ? (r.own ?? { tool: r.tool }) : r), builtIn: r.builtIn }
  }

  async function save() {
    if (!editing) return
    const rule: aihelp.Rule = { ...empty, ...ruleFromDraft(editing.draft) }
    if (await change(() => SetHelpRule(repo, rule))) editing = null
  }
</script>

<div class="help-rules" id="help-rules-list">
  <p class="hint">
    A commit says an AI tool helped when it names one: a trailer such as <code>Co-authored-by</code>, the tool as its author, or a mark on the author’s name. These rules tell the tools apart. Patterns ignore letter case;
    <code>*</code> matches any run of characters. Changes are kept in {repoName}’s git config.
  </p>
  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
  {#if data}
    <ul class="rules" aria-label="AI tool rules">
      {#each data.rules as r (r.tool)}
        {const on = $derived(!r.off)}
        <li class={['rule', !on && 'off']}>
          <span class="t">
            <span class="tool">{r.tool}{#if r.maker && r.maker !== r.tool}<span class="maker">, {r.maker}</span>{/if}</span>
            <span class="d">{matchesOf(r)}</span>
            <span class="d src">
              {#if r.builtIn && r.changed}Built in, changed in {r.changed === 'global' ? 'your global' : 'this repository’s'} config{:else if r.builtIn}Built in{:else}Added in {r.scope === 'global' ? 'your global' : 'this repository’s'} config{/if}
              · <code>{r.configKey}</code>
            </span>
          </span>
          <span class="acts">
            {#if r.builtIn || r.scope === 'local'}
              <button type="button" class="btn sm text" disabled={busy} onclick={() => edit(r)} aria-label="{r.builtIn ? 'Add to' : 'Edit'} the {r.tool} rule">{r.builtIn ? 'Add to it' : 'Edit'}</button>
            {/if}
            {#if r.builtIn && addsTo(r.own)}
              <!-- Takes away what this repository added, and leaves it on or off as it is. -->
              <button type="button" class="btn sm text" disabled={busy} onclick={() => void change(() => SetHelpRule(repo, { ...empty, tool: r.tool }))} aria-label="Use the built-in {r.tool} rule alone">Use built-in</button>
            {:else if !r.builtIn && r.scope === 'local'}
              <button type="button" class="btn sm text" disabled={busy} onclick={() => void change(() => RemoveHelpRule(repo, r.tool))} aria-label="Remove the {r.tool} rule">Remove</button>
            {/if}
          </span>
          <input type="checkbox" checked={on} disabled={busy} aria-label="Mark commits that say {r.tool} helped" onchange={(e) => void change(() => SetHelpRuleOff(repo, r.tool, !e.currentTarget.checked))} />
        </li>
      {/each}
      {#each data.keys as k (k.key)}
        <li class={['rule', k.off && 'off']}>
          <span class="t">
            <span class="tool"><code class="key">{k.key}</code> trailers</span>
            <span class="d">Name whatever tool helped: <code>{k.key}: Codex</code>.</span>
            <span class="d src">Built in · <code>{k.configKey}</code></span>
          </span>
          <span class="acts"></span>
          <input type="checkbox" checked={!k.off} disabled={busy} aria-label="Read {k.key} trailers" onchange={(e) => void change(() => SetHelpRuleOff(repo, k.key, !e.currentTarget.checked))} />
        </li>
      {/each}
    </ul>
    {#if editing}
      {const d = $derived(editing.draft)}
      <form
        class="rule-form"
        aria-label={editing.tool ? `${editing.builtIn ? 'Add to' : 'Edit'} the ${editing.tool} rule` : 'A rule for this repository'}
        onsubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {#if editing.builtIn}<p class="hint">What you add here is matched as well as the built-in patterns.</p>{/if}
        <label><span>Tool</span><input bind:value={d.tool} disabled={!!editing.tool} placeholder="Tabnine" spellcheck="false" autocomplete="off" /></label>
        <label><span>Made by</span><input bind:value={d.maker} placeholder="Optional" spellcheck="false" autocomplete="off" /></label>
        <label><span>Email</span><input bind:value={d.emails} placeholder="*@tabnine.com" spellcheck="false" autocomplete="off" /></label>
        <label><span>Name</span><input bind:value={d.names} placeholder="Tabnine*" spellcheck="false" autocomplete="off" /></label>
        <label><span>Trailer key</span><input bind:value={d.keys} placeholder="Tabnine-Session" spellcheck="false" autocomplete="off" /></label>
        <label><span>Name ends in</span><input bind:value={d.suffixes} placeholder="(tabnine)" spellcheck="false" autocomplete="off" /></label>
        <p class="hint">Several patterns go with commas between them.</p>
        <span class="form-acts">
          <button type="button" class="btn sm quiet" onclick={() => (editing = null)}>Cancel</button>
          <button type="submit" class="btn sm" disabled={busy}>Save</button>
        </span>
      </form>
    {:else}
      <button type="button" class="btn quiet add" disabled={busy} onclick={() => edit(null)}>Add a rule for this repository</button>
    {/if}
  {/if}
</div>

<style>
  .help-rules {
    flex-basis: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .rules {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rule {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 10px;
    align-items: center;
    padding: 8px 0;
    border-bottom: 1px dashed var(--hairline);
  }

  .rule.off .tool {
    color: var(--ink-mute);
    text-decoration: line-through;
  }

  .t {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .tool {
    font-size: calc(14px * var(--ui-scale));
  }

  .maker {
    color: var(--ink-mute);
  }

  .d {
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    overflow-wrap: anywhere;
  }

  .acts {
    display: inline-flex;
    gap: 4px;
  }

  input[type='checkbox'] {
    accent-color: var(--accent);
    justify-self: end;
  }

  code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .hint {
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .rule-form {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 10px;
    align-items: center;
    padding: 10px 0;
  }

  .rule-form label {
    display: contents;
    font-size: calc(13px * var(--ui-scale));
  }

  .rule-form .hint {
    grid-column: 1 / -1;
  }

  .form-acts {
    grid-column: 1 / -1;
    display: inline-flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .add {
    align-self: flex-start;
  }
</style>
