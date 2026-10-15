const { createApp } = require('./server/app');

const port = Number(process.env.PORT) || 3001;
const app = createApp();

app.listen(port, '0.0.0.0', () => {
  console.log(`Jeopardy Maker is ready at http://localhost:${port}`);
});