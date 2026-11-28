// #######################################################
// Exibe a versao do app (package.json + commit) no rodape
// #######################################################

(function () {
    const wrap = document.querySelector('.footer .wrap');
    if (!wrap) return;

    fetch('/version')
        .then((response) => response.ok ? response.json() : null)
        .then((data) => {
            if (!data || !data.version) return;
            const span = document.createElement('span');
            span.className = 'footer-version';
            span.textContent = `v${data.version}`;
            wrap.appendChild(span);
        })
        .catch(() => { /* sem versao: o rodape continua igual */ });
})();
