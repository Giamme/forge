import { look } from './probe.js'
document.querySelector('#press').addEventListener('click', () => (window.pressed = Date.now()))
look('page', (facts) => (document.querySelector('#out').textContent = JSON.stringify(facts, null, 1)))
