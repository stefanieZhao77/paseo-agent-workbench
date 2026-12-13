import {useEffect,useState} from 'react';
import {hasLocalLanguage,parseLocalePreference,selectedLanguage,setLanguage,subscribeLanguage} from '../shared/i18n';
/** Browser preference wins when set locally; host preference also works on native clients. */
export function useWorkbenchLanguage(hostValue?:unknown){
 const [preference,setPreference]=useState(selectedLanguage());
 useEffect(()=>{
  const stop=subscribeLanguage(()=>setPreference(selectedLanguage()));
  const saved=parseLocalePreference(hostValue);
  if(saved&&!hasLocalLanguage())setLanguage(saved,false);
  setPreference(selectedLanguage());
  return stop;
 },[hostValue]);
 return preference;
}
