import { createNavigationContainerRef, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NewComplaintInput } from '../domain/engine';
import type { CategoryId } from '../domain/types';

export type RootStackParamList = {
  Login: undefined;
  CreateAccount: undefined;
  ForgotPassword: { email?: string };
  Privacy: undefined;
  Directory: undefined;
  Person: { id: string };
  EditProfile: undefined;
  DeleteAccount: undefined;
  Main: undefined;
  NewComplaintStep1: undefined;
  NewComplaintStep2: { category: CategoryId; subCategory: string };
  SimilarReports: { draft: NewComplaintInput };
  ComplaintThread: { id: string };
  ConfirmFix: { id: string };
  HotspotDetail: { locationKey: string; category: CategoryId | null };
  Compose: undefined;
  SentHistory: undefined;
  BroadcastDetail: { id: string };
  ChangePassword: undefined;
  People: undefined;
  CreateStaff: undefined;
  ExportReport: undefined;
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;

export function useRootNav() {
  return useNavigation<NativeStackNavigationProp<RootStackParamList>>();
}

/** Lets code outside screens (push taps) open a screen. */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();
