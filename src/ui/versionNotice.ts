const messages = {
  ru: {
    title: 'Игра переехала',
    body: 'Разработка этой версии завершена. Мы продолжаем развивать игру по новому адресу. Все обновления выходят там.',
    open: 'Открыть новую версию',
    stay: 'Остаться в старой версии',
  },
  en: {
    title: 'The game has moved',
    body: 'Development of this version has ended. We’re working on the game at its new address. All updates will be released there.',
    open: 'Open the new version',
    stay: 'Keep playing this version',
  },
};

export function showVersionNotice(): Promise<void> {
  const dialog = document.createElement('dialog');
  dialog.className = 'version-notice';
  dialog.setAttribute('aria-labelledby', 'notice-title');
  dialog.setAttribute('aria-describedby', 'notice-body');
  dialog.innerHTML = `
    <header>
      <b>
        <svg width="30" height="28" viewBox="0 0 32 30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 13C3 -1 29 -1 30 13Q26 9 22 13Q16 9 10 13Q6 9 2 13Z" fill="currentColor"/>
          <path d="M2 13L16 26L30 13M10 13L16 26L22 13"/>
          <path d="M10 12Q11 4 16 3Q21 4 22 12" stroke="#13161b"/>
          <circle cx="16" cy="26" r="1.8" fill="currentColor"/>
        </svg>RUSSIAN BASE
      </b>
      <div>
        <button lang="ru" aria-label="Русский">RU</button>
        <button lang="en" aria-label="English">EN</button>
      </div>
    </header>
    <h1 id="notice-title"></h1>
    <p id="notice-body"></p>
    <a href="https://russian-base-simulator.pages.dev/" target="_blank" rel="noopener" autofocus>
      <span></span><span aria-hidden="true">↗</span>
    </a>
    <button></button>`;

  const languages = dialog.querySelectorAll<HTMLButtonElement>('header button');
  const stay = dialog.querySelector<HTMLButtonElement>(':scope > button')!;
  function setLanguage(language: keyof typeof messages) {
    const copy = messages[language];
    dialog.lang = language;
    dialog.querySelector('h1')!.textContent = copy.title;
    dialog.querySelector('p')!.textContent = copy.body;
    dialog.querySelector('a span')!.textContent = copy.open;
    stay.textContent = copy.stay;
    languages.forEach(button => button.setAttribute('aria-pressed', String(button.lang === language)));
  }

  languages.forEach(button => {
    button.onclick = () => setLanguage(button.lang === 'ru' ? 'ru' : 'en');
  });
  setLanguage(/^ru(-|$)/i.test(navigator.language) ? 'ru' : 'en');
  stay.onclick = () => dialog.close();
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve();
    };
    dialog.showModal();
  });
}
