export type CardsStackParamList = {
  Home: undefined;
  Fullscreen: { store: 'silpo' | 'atb'; payload: string };
  SilpoSetup: undefined;
  AtbSetup: undefined;
  Status: undefined;
};

export type RootTabParamList = {
  CardsTab: undefined;
  Receipts: undefined;
  Proposals: undefined;
};

/** @deprecated use CardsStackParamList */
export type RootStackParamList = CardsStackParamList;
