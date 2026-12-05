import {
  api
} from './api.js';
const form = document.querySelector('form');
form.querySelector('button').disabled = false;
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  document.querySelector('#login-error').textContent = '';
  try {
    await api('login', {
      method: 'POST',
      body: Object.fromEntries(new FormData(form))
    });
    location.replace('/stock/dashboard');
  } catch (error) {
    document.querySelector('#login-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
api('session').then(session => {
  if (!session.configured) document.querySelector('#login-error').textContent = '管理员尚未初始化账号，请先在服务器运行 init-user。';
}).catch(error => {
  document.querySelector('#login-error').textContent = error.message;
});