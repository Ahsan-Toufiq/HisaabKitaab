import { save } from './api';
import { Dialog, EditForm, Label } from './ui';

export function ChangePassword({token, close, done}: {token: string; close: () => void; done: () => void}) {
  return <Dialog title="Change password" close={close}>
    <EditForm label="Change password" submit={async form => {
      const {currentPassword, password, confirmPassword} = Object.fromEntries(form);
      if (password !== confirmPassword) throw new Error('The new passwords must match.');
      await save('/me/password', token, 'POST', {currentPassword, password, confirmPassword});
      done();
    }}>
      <Label title="Current password"><input type="password" name="currentPassword" autoComplete="current-password" maxLength={128} required/></Label>
      <Label title="New password" hint="Use at least 10 characters."><input type="password" name="password" autoComplete="new-password" minLength={10} maxLength={128} required/></Label>
      <Label title="Confirm new password"><input type="password" name="confirmPassword" autoComplete="new-password" minLength={10} maxLength={128} required/></Label>
    </EditForm>
  </Dialog>;
}
