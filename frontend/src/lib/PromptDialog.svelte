<script lang="ts">
  import { onMount } from 'svelte'
  import { AnswerPrompt } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { onBackend } from './events'
  import InkButton from './ui/InkButton.svelte'
  import Modal from './ui/Modal.svelte'
  import { askedDuring, unexpectedHost, type Prompt } from './promptOrigin'

  // Prompts can arrive back to back (username, then password); show them in order.
  let queue = $state<Prompt[]>([])
  let current = $derived(queue[0])
  // The app's own account of who is asking. The prompt's words can be a server's.
  let origin = $derived(current ? askedDuring(current) : '')
  let stranger = $derived(current ? unexpectedHost(current) : '')
  let value = $state('')

  function answer(ok: boolean) {
    if (!current) return
    const p = current
    void AnswerPrompt(p.id, p.kind === 'hostkey' ? 'yes' : value, ok)
    value = ''
    queue = queue.slice(1)
  }

  onMount(() => {
    const offPrompt = onBackend('askpass:prompt', (p) => (queue = [...queue, p]))
    const offExpired = onBackend('askpass:expired', (id) => (queue = queue.filter((p) => p.id !== id)))
    return () => {
      offPrompt()
      offExpired()
    }
  })
</script>

{#if current}
  {#key current.id}
    <Modal
      title={current.kind === 'hostkey' ? 'Trust this SSH host?' : 'Git needs your credentials'}
      eyebrow={current.kind === 'hostkey' ? 'a new harbour' : undefined}
      width={500}
      layer={300}
      scrimCloses={false}
      onClose={() => answer(false)}
    >
      <form
        onsubmit={(e) => {
          e.preventDefault()
          answer(true)
        }}
      >
        {#if origin}<p class="form-note origin">{origin}</p>{/if}
        {#if current.kind === 'hostkey'}
          <!-- ssh's own wording, including the key fingerprint to compare. -->
          <pre>{current.text}</pre>
          {#if stranger}<p class="form-warning" role="alert">{stranger}</p>{/if}
          <p class="form-note">Only continue if the fingerprint matches the one your Git host publishes. The key is then saved to known_hosts.</p>
          <div class="form-actions">
            <InkButton variant="secondary" onclick={() => answer(false)}>Cancel</InkButton>
            <InkButton type="submit">Trust and connect</InkButton>
          </div>
        {:else}
          <label class="form-field">
            <span>{current.text}</span>
            {#if current.kind === 'secret'}
              <input type="password" bind:value autocomplete="off" />
            {:else}
              <input bind:value autocomplete="off" />
            {/if}
          </label>
          {#if stranger}<p class="form-warning" role="alert">{stranger}</p>{/if}
          <p class="form-note">The question above is written by git or by the server. Git Revenge passes your answer to git and doesn't store it.</p>
          <div class="form-actions">
            <InkButton variant="secondary" onclick={() => answer(false)}>Cancel</InkButton>
            <InkButton type="submit">Continue</InkButton>
          </div>
        {/if}
      </form>
    </Modal>
  {/key}
{/if}

<style>
  .origin {
    color: var(--ink-soft);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  pre {
    margin: 0;
    padding: 12px 14px;
    background: var(--code-bg);
    color: var(--code-text);
    border-radius: var(--r-sm);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    line-height: 1.6;
  }
</style>
