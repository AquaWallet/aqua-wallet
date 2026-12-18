jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: jest.requireActual('./smsFormatting').smsTestUtils,
}));
jest.mock('../../src/services', () => ({
  ...jest.requireActual('../../src/services/wallet/types'),
  useTranslation: jest.requireActual('react-i18next').useTranslation,
  useUtils: jest.requireActual('./smsFormatting').smsTestUtils,
  ...jest.requireActual('../../src/services/validation/useAmountValidation'),
  ...jest.requireActual('../../src/services/errors/useErrorMessage'),
}));
jest.mock('../../src/components', () => ({
  ...jest.requireActual('../../src/components/Button/AquaButton'),
  ...jest.requireActual('../../src/components/Card/AquaCard'),
  ...jest.requireActual('../../src/components/Countdown/AquaCountdown'),
  ...jest.requireActual('../../src/components/Icon/AquaIcon'),
  ...jest.requireActual('../../src/components/ListItem/AquaListItem'),
  ...jest.requireActual('../../src/components/Progress/Progress'),
  ...jest.requireActual('../../src/components/Text/AquaText'),
  ...jest.requireActual('../../src/components/Tile/AquaFeeTile'),
  ...jest.requireActual('../../src/components/Transaction/AquaTransactionSummary'),
  ...jest.requireActual('../../src/components/Transaction/AquaTransactionIcon'),
  ...jest.requireActual('../../src/components/Transaction/TransactionDetailRows'),
  ...jest.requireActual('../../src/components/SearchableList/SearchableList'),
  ...jest.requireActual('../../src/components/EmptyListState/EmptyListState'),
  ...jest.requireActual('../../src/components/SwipeableRow/AquaSwipeableRow'),
  ...jest.requireActual('../../src/components/Toast/AquaToastProvider'),
  ...jest.requireActual('../../src/components/Toast/useCopyToClipboard'),
  ...jest.requireActual('../../src/components/AppBar/AquaTopAppBar'),
  ...jest.requireActual('../../src/components/Modal/AquaModalSheet'),
  ...jest.requireActual('../../src/components/SegmentedControl/AquaSegmentedControl'),
  ...jest.requireActual('../../src/components/SearchField/AquaSearchField'),
  ...jest.requireActual('../../src/components/Controls/Radio'),
  ...jest.requireActual('../../src/components/CountryFlag/AquaCountryFlag'),
  ...jest.requireActual('../../src/components/Icon/AquaRingedIcon'),
}));
jest.mock('../../src/components/send', () =>
  jest.requireActual('../../src/components/send/ConfirmationSlider'),
);

jest.mock('../../src/navigation', () => ({
  ...jest.requireActual('../../src/navigation/useAppNavigation'),
  ...jest.requireActual('../../src/navigation/types'),
}));
