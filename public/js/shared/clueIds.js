function categoryIdFrom(clueId) {
  return clueId.split(':')[0];
}

function rowIndexFrom(clueId) {
  return Number(clueId.split(':')[1]);
}

export { categoryIdFrom, rowIndexFrom };