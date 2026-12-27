import './shared/ui/Accessibility.js';

const pageModules = {
  start: () => import('./pages/start/StartPageController.js'),
  boards: () => import('./pages/boards/BoardsPageController.js'),
  editor: () => import('./pages/editor/EditorPageController.js'),
  'live-game': () => import('./pages/live-game/LiveGamePageController.js'),
  presentation: () => import('./pages/presentation/PresentationPageController.js')
};

const pageName = document.body.dataset.page;
const loadPage = pageModules[pageName];

if (loadPage) {
  const pageModule = await loadPage();
  new pageModule.default();
}