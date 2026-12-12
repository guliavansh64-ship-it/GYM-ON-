// GymOn brand page: copy a palette value with a visible, accessible confirmation.
(() => {
  document.querySelectorAll('[data-copy-color]').forEach(button => {
    button.addEventListener('click', async () => {
      const value = button.dataset.copyColor
      const status = button.querySelector('.copy-status')
      try {
        await navigator.clipboard.writeText(value)
        if (status) status.textContent = 'Copied'
      } catch {
        if (status) status.textContent = value
      }
      window.setTimeout(() => { if (status) status.textContent = 'Tap to copy' }, 1400)
    })
  })
})()
