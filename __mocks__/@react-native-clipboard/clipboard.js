/* global jest */
let value = '';
module.exports = {
  setString: jest.fn(text => {
    value = text;
  }),
  getString: jest.fn(async () => value),
};
