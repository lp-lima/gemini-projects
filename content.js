// content.js
console.log("Gemini Projects extension loaded");

let rootItems = [];
let dragSourceId = null;
let isCollapsed = false;
let sidebarWidth = 320;

function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

function updateAppLayout() {
  document.documentElement.style.setProperty('--gp-sidebar-width', (isCollapsed ? 0 : sidebarWidth) + 'px');
  
  // Directly target Gemini's root application container to physically squeeze it
  const chatApp = document.querySelector('chat-app') || document.body.firstElementChild;
  if (chatApp && chatApp.id !== 'gemini-projects-sidebar') {
    // Force the app container to shrink, yielding space for our sidebar
    chatApp.style.width = `calc(100vw - ${(isCollapsed ? 0 : sidebarWidth)}px)`;
    chatApp.style.maxWidth = `calc(100vw - ${(isCollapsed ? 0 : sidebarWidth)}px)`;
    
    // Smooth animation unless we are actively dragging
    if (!document.documentElement.classList.contains('gp-resizing')) {
      chatApp.style.transition = 'width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1), max-width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)';
    } else {
      chatApp.style.transition = 'none';
    }
  }
}

function saveState() {
  chrome.storage.local.set({ 
    geminiItems: rootItems, 
    geminiSidebarCollapsed: isCollapsed,
    geminiSidebarWidth: sidebarWidth
  });
}

function loadState() {
  chrome.storage.local.get(['geminiItems', 'geminiSidebarCollapsed', 'geminiSidebarWidth'], (result) => {
    if (result.geminiItems) rootItems = result.geminiItems;
    if (result.geminiSidebarCollapsed !== undefined) isCollapsed = result.geminiSidebarCollapsed;
    if (result.geminiSidebarWidth !== undefined) sidebarWidth = result.geminiSidebarWidth;
    
    const sidebar = document.getElementById('gemini-projects-sidebar');
    if (sidebar) {
      if (isCollapsed) sidebar.classList.add('collapsed');
      else sidebar.classList.remove('collapsed');
      sidebar.style.width = sidebarWidth + 'px';
      updateToggleButton();
      
      // Delay initial layout push slightly to ensure Gemini has loaded its DOM
      setTimeout(updateAppLayout, 500);
    }

    renderUI();
  });
}

function findItem(itemsList, id) {
  for (let i = 0; i < itemsList.length; i++) {
    if (itemsList[i].id === id) return { item: itemsList[i], parentList: itemsList, index: i };
    if (itemsList[i].type === 'folder' && itemsList[i].children) {
      const found = findItem(itemsList[i].children, id);
      if (found) return found;
    }
  }
  return null;
}

function deleteItem(id) {
  const found = findItem(rootItems, id);
  if (found) {
    found.parentList.splice(found.index, 1);
    saveState();
    renderUI();
  }
}

function moveItem(sourceId, targetFolderId) {
  const source = findItem(rootItems, sourceId);
  if (!source) return;

  let targetList = rootItems;
  if (targetFolderId !== 'root') {
    const target = findItem(rootItems, targetFolderId);
    if (!target || target.item.type !== 'folder') return;
    targetList = target.item.children;
  }

  if (source.item.type === 'folder') {
    if (sourceId === targetFolderId) return;
    const json = JSON.stringify(source.item);
    if (json.includes(`"id":"${targetFolderId}"`)) return;
  }

  source.parentList.splice(source.index, 1);
  targetList.push(source.item);
  saveState();
  renderUI();
}

function handleDrop(e, targetFolderId) {
  e.stopPropagation();
  document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));

  if (dragSourceId) {
    if (dragSourceId !== targetFolderId) moveItem(dragSourceId, targetFolderId);
    dragSourceId = null;
  } else {
    const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (url && url.includes('gemini.google.com/app/')) {
      const html = e.dataTransfer.getData('text/html');
      let title = "Imported Chat";
      if (html) {
        const temp = document.createElement('div');
        temp.innerHTML = html;
        const a = temp.querySelector('a');
        if (a && a.textContent) title = a.textContent.trim();
        else if (temp.textContent) title = temp.textContent.trim();
      }
      title = prompt("Name this imported chat:", title);
      if (title) {
         let targetList = rootItems;
         if (targetFolderId !== 'root') {
           const target = findItem(rootItems, targetFolderId);
           if (target && target.item.type === 'folder') {
             targetList = target.item.children;
             target.item.expanded = true;
           }
         }
         targetList.push({ id: generateId(), type: 'chat', title: title, url: url });
         saveState();
         renderUI();
      }
    }
  }
}

function sortAlphabetically(itemsList) {
  itemsList.sort((a, b) => {
    const nameA = (a.type === 'folder' ? a.name : a.title).toLowerCase();
    const nameB = (b.type === 'folder' ? b.name : b.title).toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

function exportCurrentChat() {
  const nodes = document.querySelectorAll('user-query, model-response, .user-query, .model-response');
  if (nodes.length === 0) {
    alert("Could not find any chat messages on this page. Are you in a Gemini conversation?");
    return;
  }

  let md = "# Gemini Chat Export\n\n";
  let title = document.title.replace(' - Gemini', '').trim() || 'Gemini_Chat';
  
  nodes.forEach(node => {
    const tag = node.tagName.toLowerCase();
    const isUser = tag === 'user-query' || node.classList.contains('user-query');
    const role = isUser ? "**User:**" : "**Gemini:**";
    md += `${role}\n\n${node.innerText.trim()}\n\n---\n\n`;
  });

  const blob = new Blob([md], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportData() {
  const dataStr = JSON.stringify(rootItems, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = 'gemini_projects.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function importData() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (Array.isArray(parsed)) {
          rootItems = parsed;
          saveState();
          renderUI();
        } else {
          alert('Invalid file format.');
        }
      } catch (err) {
        alert('Failed to parse JSON file.');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function updateToggleButton() {
  const btn = document.getElementById('gp-toggle-btn');
  if (btn) {
    btn.innerHTML = isCollapsed ? `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
    ` : `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
    `;
  }
}

function injectSidebar() {
  if (document.getElementById('gemini-projects-sidebar')) return;

  const sidebar = document.createElement('div');
  sidebar.id = 'gemini-projects-sidebar';
  if (isCollapsed) sidebar.classList.add('collapsed');

  const resizer = document.createElement('div');
  resizer.id = 'gp-resizer';
  sidebar.appendChild(resizer);

  let isResizing = false;
  resizer.addEventListener('mousedown', (e) => {
    isResizing = true;
    document.documentElement.classList.add('gp-resizing'); 
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none'; 
    e.preventDefault(); 
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    let newWidth = window.innerWidth - e.clientX;
    if (newWidth < 250) newWidth = 250;
    if (newWidth > 800) newWidth = 800;
    sidebar.style.width = newWidth + 'px';
    sidebarWidth = newWidth;
    updateAppLayout(); 
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      document.documentElement.classList.remove('gp-resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      saveState();
    }
  });

  const toggleBtn = document.createElement('div');
  toggleBtn.id = 'gp-toggle-btn';
  toggleBtn.onclick = () => {
    isCollapsed = !isCollapsed;
    if (isCollapsed) sidebar.classList.add('collapsed');
    else sidebar.classList.remove('collapsed');
    updateToggleButton();
    updateAppLayout();
    saveState();
  };
  sidebar.appendChild(toggleBtn);
  
  const header = document.createElement('div');
  header.className = 'gemini-sidebar-header';

  const title = document.createElement('h2');
  title.innerText = 'Projects';
  header.appendChild(title);

  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'gemini-actions';

  const addFolderBtn = document.createElement('button');
  addFolderBtn.innerText = 'New Folder';
  addFolderBtn.title = 'New Folder';
  addFolderBtn.onclick = () => {
    const name = prompt("Enter folder name:");
    if (name) {
      rootItems.push({ id: generateId(), type: 'folder', name, children: [], expanded: true });
      saveState();
      renderUI();
    }
  };

  const addChatBtn = document.createElement('button');
  addChatBtn.innerText = 'Add current chat';
  addChatBtn.title = 'Add Current Chat';
  addChatBtn.onclick = () => {
    const chatUrl = window.location.href;
    if (!chatUrl.includes('/app/')) {
      alert("Please navigate to a specific chat first.");
      return;
    }
    
    let defaultTitle = "My Chat";
    const name = prompt("Name this chat:", defaultTitle);
    if (name) {
      rootItems.push({ id: generateId(), type: 'chat', title: name, url: chatUrl });
      saveState();
      renderUI();
    }
  };

  const sortBtn = document.createElement('button');
  sortBtn.innerText = 'A-Z';
  sortBtn.title = 'Sort all root items';
  sortBtn.onclick = () => {
    sortAlphabetically(rootItems);
    saveState();
    renderUI();
  };

  const dlChatBtn = document.createElement('button');
  dlChatBtn.innerText = '⬇️ Chat';
  dlChatBtn.title = 'Download Current Chat to Markdown';
  dlChatBtn.onclick = exportCurrentChat;

  actionsDiv.appendChild(addFolderBtn);
  actionsDiv.appendChild(addChatBtn);
  actionsDiv.appendChild(dlChatBtn);
  actionsDiv.appendChild(sortBtn);
  header.appendChild(actionsDiv);
  sidebar.appendChild(header);

  const container = document.createElement('div');
  container.id = 'gemini-items-container';
  
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    container.classList.add('drag-over');
  });
  container.addEventListener('dragleave', () => {
    container.classList.remove('drag-over');
  });
  container.addEventListener('drop', (e) => {
    e.preventDefault();
    handleDrop(e, 'root');
  });

  sidebar.appendChild(container);

  const footer = document.createElement('div');
  footer.className = 'gemini-footer';

  const exportBtn = document.createElement('button');
  exportBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    Export
  `;
  exportBtn.onclick = exportData;

  const importBtn = document.createElement('button');
  importBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
    Import
  `;
  importBtn.onclick = importData;

  footer.appendChild(exportBtn);
  footer.appendChild(importBtn);

  sidebar.appendChild(footer);

  document.body.appendChild(sidebar);
  
  loadState();
}

function renderTree(itemsList, parentEl) {
  itemsList.forEach((item) => {
    const el = document.createElement('div');
    el.className = 'gemini-item ' + item.type;

    if (item.type === 'folder') {
      const header = document.createElement('div');
      header.className = 'gemini-folder-header';
      header.draggable = true;
      header.title = item.name; 
      
      header.addEventListener('dragstart', (e) => {
        dragSourceId = item.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.id);
        e.stopPropagation(); 
      });

      header.addEventListener('dragend', () => {
        dragSourceId = null;
        document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
      });

      const toggle = document.createElement('span');
      toggle.className = 'gemini-folder-toggle';
      toggle.innerHTML = item.expanded ? `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
      ` : `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
      `;
      toggle.onclick = () => {
        item.expanded = !item.expanded;
        saveState();
        renderUI();
      };
      
      const title = document.createElement('span');
      title.className = 'gemini-folder-title';
      title.innerText = item.name;
      
      const folderActions = document.createElement('div');
      folderActions.className = 'gemini-folder-actions';

      const sortFolderBtn = document.createElement('button');
      sortFolderBtn.innerHTML = '<span style="font-size:10px; font-weight:bold;">A-Z</span>';
      sortFolderBtn.title = 'Sort contents';
      sortFolderBtn.onclick = (e) => {
        sortAlphabetically(item.children);
        saveState();
        renderUI();
      };

      const addSubBtn = document.createElement('button');
      addSubBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
      `;
      addSubBtn.title = 'Add Subfolder';
      addSubBtn.onclick = () => {
        const name = prompt("Enter subfolder name:");
        if (name) {
          item.children.push({ id: generateId(), type: 'folder', name, children: [], expanded: true });
          item.expanded = true;
          saveState();
          renderUI();
        }
      };
      
      const delBtn = document.createElement('button');
      delBtn.className = 'gemini-del-btn';
      delBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
      `;
      delBtn.title = 'Delete Folder';
      delBtn.onclick = () => {
        if(confirm("Delete folder and all contents?")) {
          deleteItem(item.id);
        }
      };

      folderActions.appendChild(sortFolderBtn);
      folderActions.appendChild(addSubBtn);
      folderActions.appendChild(delBtn);

      header.appendChild(toggle);
      header.appendChild(title);
      header.appendChild(folderActions);
      el.appendChild(header);

      const childrenContainer = document.createElement('div');
      childrenContainer.className = 'gemini-folder-children';
      if (!item.expanded) {
        childrenContainer.style.display = 'none';
      }

      header.addEventListener('dragover', (e) => {
        e.preventDefault();
        header.classList.add('drag-over');
      });
      header.addEventListener('dragleave', () => {
        header.classList.remove('drag-over');
      });
      header.addEventListener('drop', (e) => {
        e.preventDefault();
        handleDrop(e, item.id);
      });

      renderTree(item.children, childrenContainer);
      el.appendChild(childrenContainer);

    } else if (item.type === 'chat') {
      el.draggable = true; 
      
      el.addEventListener('dragstart', (e) => {
        dragSourceId = item.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.id);
        e.stopPropagation(); 
      });

      el.addEventListener('dragend', () => {
        dragSourceId = null;
        document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
      });

      const title = document.createElement('a');
      title.className = 'gemini-chat-title';
      title.href = item.url;
      title.title = item.title;
      title.innerHTML = `
        <span class="gemini-chat-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></span>
        ${item.title}
      `;

      const delBtn = document.createElement('button');
      delBtn.className = 'gemini-del-btn';
      delBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      `;
      delBtn.title = 'Remove chat';
      delBtn.onclick = () => deleteItem(item.id);

      el.appendChild(title);
      el.appendChild(delBtn);
    }

    parentEl.appendChild(el);
  });
}

function renderUI() {
  const container = document.getElementById('gemini-items-container');
  if (!container) return;
  container.innerHTML = '';
  renderTree(rootItems, container);
}

const observer = new MutationObserver((mutations) => {
  if (document.body) injectSidebar();
});
observer.observe(document.documentElement, { childList: true, subtree: true });

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  injectSidebar();
} else {
  document.addEventListener('DOMContentLoaded', injectSidebar);
}
