import { AuthView } from '@clerk/expo/native-components';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useColors } from '@/lib/theme';

export default function SignIn() {
    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: useColors().background }}>
            <AuthView isDismissible={false} preferredEmailStrategy="email_code" />
        </SafeAreaView>
    );
}
