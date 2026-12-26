export const $ = (id) => document.getElementById(id);
export const text = (id, value) => {
  if ($(id).textContent !== value) $(id).textContent = value;
};
