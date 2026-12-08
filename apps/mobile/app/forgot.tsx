import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AppButton } from '../src/components/AppButton';
import { FormField } from '../src/components/FormField';
import { ErrorState } from '../src/components/Feedback';
import { useAuth } from '../src/context/AuthContext';
import { palette } from '../src/theme';

export default function ForgotPasswordScreen() {
  const { resetPassword } = useAuth(); const router = useRouter();
  const [identifier, setIdentifier] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [sent, setSent] = useState(false);
  async function submit() {
    if (!identifier.trim()) { setError('Enter your User ID / Roll Number.'); return; }
    setBusy(true); setError('');
    try {
      await resetPassword(identifier.trim());
      setSent(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send reset link. Please try again.'); }
    finally { setBusy(false); }
  }
  if (sent) return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={styles.brand}><Image source={require('../assets/bits-seal.jpg')} style={styles.seal} accessibilityLabel="Official BITS Kurnool seal"/><Text style={styles.fullName}>Brindavan Institute of Technology &amp; Science</Text><Text style={styles.brandShort}>BITS Kurnool</Text></View>
    <View style={styles.form}><Text style={styles.formTitle}>Password reset sent</Text><Text style={styles.formSub}>If an account exists for this User ID, a reset link has been sent to the email address on file.</Text>
    <AppButton title="Return to sign in" onPress={()=>router.replace('/login' as never)} icon={<Ionicons name="log-in-outline" size={17} color="#fff"/>}/>
    </View>
    <Text style={styles.location}>NH-7, Peddatekur, Kurnool – 518218, Andhra Pradesh, India</Text>
  </ScrollView></KeyboardAvoidingView>;

  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={styles.brand}><Image source={require('../assets/bits-seal.jpg')} style={styles.seal} accessibilityLabel="Official BITS Kurnool seal"/><Text style={styles.fullName}>Brindavan Institute of Technology &amp; Science</Text><Text style={styles.brandShort}>BITS Kurnool</Text><Text style={styles.subtitle}>Reset your password</Text></View>
    <View style={styles.form}><Text style={styles.formTitle}>Forgot password</Text><Text style={styles.formSub}>Enter your User ID / Roll Number and we will send a reset link to your registered email.</Text>
      <FormField label="User ID / Roll Number" autoCapitalize="none" autoCorrect={false} value={identifier} onChangeText={setIdentifier} placeholder="Enter your user ID" returnKeyType="go" onSubmitEditing={submit}/>
      {error ? <ErrorState message={error}/> : null}
      <AppButton title="Send reset link" onPress={submit} loading={busy} disabled={busy} icon={<Ionicons name="mail-outline" size={17} color="#fff"/>}/>
      <Text style={styles.divider}>OR</Text>
      <AppButton title="Return to sign in" variant="secondary" onPress={()=>router.replace('/login' as never)} icon={<Ionicons name="log-in-outline" size={17} color={palette.navy}/>}/>
    </View>
    <Text style={styles.location}>NH-7, Peddatekur, Kurnool – 518218, Andhra Pradesh, India</Text>
  </ScrollView></KeyboardAvoidingView>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:palette.navy},page:{alignItems:'center',paddingHorizontal:20,paddingTop:34,paddingBottom:28},brand:{alignItems:'center',marginBottom:24},seal:{width:88,height:88,borderRadius:44,backgroundColor:'#fff',borderWidth:2,borderColor:'#bfd2e8',marginBottom:12},fullName:{color:'#d8e5f3',fontSize:11,fontWeight:'800',textAlign:'center'},brandShort:{color:'#fff',fontSize:30,fontWeight:'900',letterSpacing:.4,marginTop:5},subtitle:{color:'#bed0e6',fontSize:12,marginTop:5,textAlign:'center'},form:{width:'100%',maxWidth:480,borderRadius:20,backgroundColor:'#fff',padding:19,borderWidth:1,borderColor:'#dfe8f2'},formTitle:{fontSize:20,fontWeight:'900',color:palette.ink},formSub:{fontSize:11,color:palette.muted,marginTop:5,marginBottom:18},divider:{color:palette.muted,fontSize:9,fontWeight:'800',marginVertical:10,textAlign:'center'},location:{fontSize:9,color:'#a8bbd3',textAlign:'center',marginTop:18}});
