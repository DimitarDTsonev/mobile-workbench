// Sample data. Edit the routes and save the file.
const routes = [
  {
    id: 'rila', name: 'Seven Lakes', mountain: 'Rila',
    distance: '9 km', time: '4 h', level: 'Moderate',
    description: 'Above the forests of Rila, the trail winds past glacial lakes. From the ridge, the water looks as blue as the sky.'
  },
  {
    id: 'vitosha', name: 'Golden Bridges', mountain: 'Vitosha',
    distance: '3 km', time: '1 h', level: 'Easy',
    description: 'A short walk in the shade of beech trees. Golden lichen catches the light on the boulders of the stone river.'
  },
  {
    id: 'pirin', name: 'Vihren Peak', mountain: 'Pirin',
    distance: '7 km', time: '6 h', level: 'Hard',
    description: 'The white marble slopes of Vihren rise above small lakes. On a clear day you can see the jagged ridges of Pirin from the summit.'
  }
];

const saved = document.querySelector('#saved');
const filters = document.querySelector('#filters');
const list = document.querySelector('#routes');
const dialog = document.querySelector('dialog');
const levels = ['All', 'Easy', 'Moderate', 'Hard'];
let activeLevel = 0;
let savedOnly = false;
let favorites = new Set();
try {
  favorites = new Set(JSON.parse(localStorage.getItem('savedRoutes')));
} catch {
  // Some embedded browsers block local storage.
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
}

function metrics(route) {
  return `<span class="metrics">
    <span>${icon('trail')}${route.distance}</span>
    <span>${icon('clock')}${route.time}</span>
    <span>${icon('level')}${route.level}</span>
  </span>`;
}

function card(route, featured) {
  return `<article class="${featured ? 'featured' : 'compact'}">
    <button class="open" data-open="${route.id}" aria-haspopup="dialog">
      <img src="./${route.id}.svg" alt="">
      <span class="place">${featured ? icon('pin') : ''}${route.mountain}</span>
      <strong>${route.name}</strong>
      ${metrics(route)}
      ${featured ? `<span class="go">${icon('arrow')}</span>` : ''}
    </button>
    <button class="save" data-save="${route.id}" aria-label="Save ${route.name}"
            aria-pressed="${favorites.has(route.id)}">${icon('bookmark')}</button>
  </article>`;
}

function render() {
  saved.setAttribute('aria-pressed', savedOnly);
  document.querySelector('h1').textContent = savedOnly ? 'Saved trails' : 'Where to today?';
  Array.from(filters.children).forEach((button, index) => {
    button.setAttribute('aria-pressed', index === activeLevel);
  });
  const [first, ...others] = routes.filter(route =>
    (!savedOnly || favorites.has(route.id)) &&
    (!activeLevel || route.level === levels[activeLevel])
  );
  if (!first) {
    list.innerHTML = `<div class="empty">
      ${icon('bookmark')}
      <p>${activeLevel ? 'No saved trails at this difficulty.' :
        'Bookmark a trail to find it here.'}</p>
      <button class="pill" data-all>Show all trails</button>
    </div>`;
    return;
  }
  list.innerHTML = card(first, true) + (others.length ? `
    <h2>More trails</h2>
    ${others.map(route => card(route, false)).join('')}` : '');
}

function showDetails(route) {
  dialog.innerHTML = `
    <img src="./${route.id}.svg" alt="">
    <button class="close" aria-label="Close" autofocus>${icon('cross')}</button>
    <div class="details">
      <span class="place">${icon('pin')}${route.mountain}</span>
      <h2 id="route-name">${route.name}</h2>
      ${metrics(route)}
      <p>${route.description}</p>
      <small>Demo trail with sample data</small>
      <button class="pill" data-save="${route.id}">
        ${icon('bookmark')}${favorites.has(route.id) ? 'Remove from saved' : 'Save trail'}
      </button>
    </div>`;
  dialog.showModal();
}

function toggleFavorite(id) {
  if (favorites.has(id)) favorites.delete(id);
  else favorites.add(id);
  try {
    localStorage.setItem('savedRoutes', JSON.stringify([...favorites]));
  } catch {
    // Trails stay saved for this session.
  }
  const button = list.querySelector(`[data-save="${id}"]`);
  if (savedOnly) {
    render();
    saved.focus();
  } else {
    button.setAttribute('aria-pressed', favorites.has(id));
  }
}

saved.addEventListener('click', () => {
  savedOnly = !savedOnly;
  activeLevel = 0;
  render();
});

filters.addEventListener('click', event => {
  const index = Array.from(filters.children).indexOf(event.target);
  if (index < 0) return;
  activeLevel = index;
  render();
});

list.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-all')) {
    savedOnly = false;
    activeLevel = 0;
    render();
    saved.focus();
  } else if (button.dataset.save) {
    toggleFavorite(button.dataset.save);
  } else if (button.dataset.open) {
    showDetails(routes.find(route => route.id === button.dataset.open));
  }
});

dialog.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button || event.target === dialog) dialog.close();
  if (button?.dataset.save) toggleFavorite(button.dataset.save);
});

render();
