/* global jest */
const React = jest.requireActual('react');
const { View } = jest.requireActual('react-native');
module.exports = props => React.createElement(View, props);
