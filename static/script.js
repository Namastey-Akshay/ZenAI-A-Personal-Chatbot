let currentSessionId = null;
let selectedFiles = [];

const chatMessages = document.getElementById('chat-messages');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const attachBtn = document.getElementById('attach-btn');
const fileInput = document.getElementById('file-input');
const attachmentsBar = document.getElementById('attachments-bar');
const sidebar = document.getElementById('sidebar');
const sidebarToggle = document.getElementById('sidebar-toggle');
const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const newChatBtn = document.getElementById('new-chat-btn');
const historyList = document.getElementById('chat-history-list');
const themeToggle = document.getElementById('theme-toggle');

marked.setOptions({
    breaks: true,
    gfm: true,
    highlight(code, lang) {
        if (lang && hljs.getLanguage(lang)) {
            return hljs.highlight(code, { language: lang }).value;
        }
        return hljs.highlightAuto(code).value;
    }
});

// Toggle Left History Sidebar
function setSidebarState(collapsed) {
    sidebar.classList.toggle('collapsed', collapsed);
    if (window.innerWidth <= 820) {
        sidebarBackdrop.classList.toggle('show', !collapsed);
    }
}

sidebarToggle.addEventListener('click', () => {
    setSidebarState(!sidebar.classList.contains('collapsed'));
});

sidebarCloseBtn.addEventListener('click', () => {
    setSidebarState(true);
});

sidebarBackdrop.addEventListener('click', () => {
    setSidebarState(true);
});

if (window.innerWidth <= 820) {
    sidebar.classList.add('collapsed');
}

// Toggle Light/Dark Theme
themeToggle.addEventListener('click', () => {
    const isLight = document.body.classList.toggle('light-mode');
    themeToggle.innerHTML = isLight
        ? '<i class="fa-solid fa-moon"></i>'
        : '<i class="fa-solid fa-sun"></i>';
});

// Auto-resize textarea
function resizeTextarea() {
    userInput.style.height = 'auto';
    userInput.style.height = `${Math.min(userInput.scrollHeight, 170)}px`;
}

userInput.addEventListener('input', resizeTextarea);

// Enter sends prompt; Shift + Enter inserts a new line
userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

sendBtn.addEventListener('click', sendMessage);

// File & Image Picker
attachBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
    const incoming = Array.from(fileInput.files || []);
    selectedFiles.push(...incoming);
    fileInput.value = '';
    renderAttachmentsBar();
});

function renderAttachmentsBar() {
    attachmentsBar.innerHTML = '';
    selectedFiles.forEach((file, index) => {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip';

        if (file.type.startsWith('image/')) {
            const img = document.createElement('img');
            img.className = 'attachment-thumb';
            img.src = URL.createObjectURL(file);
            img.alt = file.name;
            chip.appendChild(img);
        } else {
            const icon = document.createElement('i');
            icon.className = 'fa-regular fa-file-lines';
            icon.style.color = 'var(--accent)';
            chip.appendChild(icon);
        }

        const nameSpan = document.createElement('span');
        nameSpan.className = 'attachment-name';
        nameSpan.textContent = file.name;
        chip.appendChild(nameSpan);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'remove-chip-btn';
        removeBtn.title = 'Remove file';
        removeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        removeBtn.addEventListener('click', () => {
            selectedFiles.splice(index, 1);
            renderAttachmentsBar();
        });

        chip.appendChild(removeBtn);
        attachmentsBar.appendChild(chip);
    });
}

newChatBtn.addEventListener('click', () => {
    currentSessionId = null;
    selectedFiles = [];
    renderAttachmentsBar();
    chatMessages.innerHTML = `
        <div class="empty-state" id="welcome-screen">
            <div class="empty-badge"><i class="fa-solid fa-bolt"></i> ZenAI Workspace</div>
            <h1>New thread started</h1>
            <p>Attach files or images, or type a prompt below.</p>
        </div>`;
    document.querySelectorAll('.history-item').forEach(el => el.classList.remove('active'));
    userInput.focus();
});

function formatBotResponse(rawMarkdown) {
    const cleanHtml = DOMPurify.sanitize(marked.parse(rawMarkdown));
    const container = document.createElement('div');
    container.innerHTML = cleanHtml;

    container.querySelectorAll('pre').forEach((pre) => {
        const codeEl = pre.querySelector('code');
        let lang = 'code';
        if (codeEl && codeEl.className) {
            const match = codeEl.className.match(/language-([a-zA-Z0-9_-]+)/);
            if (match) lang = match[1];
        }

        const card = document.createElement('div');
        card.className = 'code-card';

        const header = document.createElement('div');
        header.className = 'code-card-header';
        header.innerHTML = `
            <span>${lang}</span>
            <button type="button" class="copy-btn"><i class="fa-regular fa-copy"></i> Copy</button>
        `;

        const copyBtn = header.querySelector('.copy-btn');
        copyBtn.addEventListener('click', async () => {
            const textToCopy = codeEl ? codeEl.textContent : pre.textContent;
            await navigator.clipboard.writeText(textToCopy);
            copyBtn.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
            setTimeout(() => {
                copyBtn.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`;
            }, 1800);
        });

        pre.parentNode.insertBefore(card, pre);
        card.appendChild(header);
        card.appendChild(pre);
    });

    return container;
}

function appendMessage(role, content) {
    const welcome = document.getElementById('welcome-screen');
    if (welcome) welcome.remove();

    const row = document.createElement('div');
    row.className = `msg-row ${role}`;

    if (role === 'user') {
        const bubble = document.createElement('div');
        bubble.className = 'user-bubble';
        bubble.textContent = content;
        row.appendChild(bubble);
    } else {
        const glyph = document.createElement('div');
        glyph.className = 'zen-glyph sm';
        glyph.innerHTML = '<i class="fa-solid fa-bolt"></i>';

        const body = document.createElement('div');
        body.className = 'bot-body';
        body.appendChild(formatBotResponse(content));

        row.appendChild(glyph);
        row.appendChild(body);
    }

    chatMessages.appendChild(row);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return row;
}

async function sendMessage() {
    const message = userInput.value.trim();
    if (!message && selectedFiles.length === 0) return;

    const filesToSend = [...selectedFiles];
    const displayUserText = filesToSend.length
        ? `Attached: ${filesToSend.map(f => f.name).join(', ')}${message ? `\n\n${message}` : ''}`
        : message;

    userInput.value = '';
    resizeTextarea();
    selectedFiles = [];
    renderAttachmentsBar();

    appendMessage('user', displayUserText);
    const thinkingRow = appendMessage('model', '*Analyzing...*');

    const formData = new FormData();
    formData.append('message', message);
    if (currentSessionId) {
        formData.append('session_id', String(currentSessionId));
    }
    filesToSend.forEach(file => formData.append('files', file));

    try {
        const res = await fetch('/chat', {
            method: 'POST',
            body: formData
        });
        const data = await res.json();
        thinkingRow.remove();

        if (data.error) {
            appendMessage('model', `**Error:** ${data.error}`);
        } else {
            appendMessage('model', data.response);
            if (!currentSessionId) {
                currentSessionId = data.session_id;
                await loadSidebarHistory();
            }
        }
    } catch (err) {
        thinkingRow.remove();
        appendMessage('model', `**Network Error:** Could not connect to ZenAI server.`);
    }
}

async function loadSidebarHistory() {
    const res = await fetch('/api/sessions');
    if (!res.ok) return;
    const sessions = await res.json();
    historyList.innerHTML = '';

    sessions.forEach(session => {
        const item = document.createElement('div');
        item.className = `history-item ${session.id === currentSessionId ? 'active' : ''}`;
        item.innerHTML = `
            <span class="history-title"><i class="fa-regular fa-message" style="margin-right:8px;"></i>${session.title}</span>
            <button type="button" class="delete-chat-btn" title="Delete Thread"><i class="fa-solid fa-trash"></i></button>
        `;

        item.addEventListener('click', (e) => {
            if (e.target.closest('.delete-chat-btn')) return;
            loadChatSession(session.id);
        });

        item.querySelector('.delete-chat-btn').addEventListener('click', async (e) => {
            e.stopPropagation();
            await fetch(`/api/sessions/${session.id}`, { method: 'DELETE' });
            if (currentSessionId === session.id) newChatBtn.click();
            await loadSidebarHistory();
        });

        historyList.appendChild(item);
    });
}

async function loadChatSession(sessionId) {
    currentSessionId = sessionId;
    const res = await fetch(`/api/sessions/${sessionId}`);
    if (!res.ok) return;
    const data = await res.json();

    chatMessages.innerHTML = '';
    data.messages.forEach(msg => appendMessage(msg.role, msg.content));
    await loadSidebarHistory();
    if (window.innerWidth <= 820) {
        setSidebarState(true);
    }
}

loadSidebarHistory();