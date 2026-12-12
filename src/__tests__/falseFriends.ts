// Everyday sentences that must NOT create any emergency fact. Each line hides a word that contains, sounds like,
// or overlaps a trigger ("jaag" ⊃ "aag", "aage", "dil se", "current location", "shock lagaa sunke"...).
// If a rule ever matches one of these, a wrong first-aid card or a wrong urgency could follow.
export const FALSE_FRIENDS: string[] = [
  // contains "aag" / fire-like
  'Woh jaag rahe hain', 'Driver bhaag gaya', 'Bhaago bhaago jaldi', 'Aage wale ghar mein rehte hain', 'Thoda aage aa jaiye', 'Agra se aaye hain',
  'Kapde pe daag lag gaya', 'Aaj saag banaya tha', 'Raag sun rahe the', 'Bhagwan ka shukar hai', 'Saamne aage wala mod', 'Jhaag wala sabun',
  'वो जाग रहे हैं', 'वो भाग गया', 'आगे वाले घर में', 'सामने आगे', 'આગળ જાઓ', 'સામે આગળ', 'આગળના ઘરમાં',
  // "jal" (water) / "jalebi" / "jaldi"
  'Jaldi aao please', 'Jalebi le ke aa raha tha', 'Jal board ka office', 'जल्दी आइए', 'જલ્દી આવો',
  // "current", "shock" figurative
  'Current location bhejta hoon', 'Current time kya hai', 'Mujhe toh shock lag gaya sunke', 'Light chali gayi hai', 'Bijli ka bill bharna hai',
  // "doob" / water / swimming
  'Suraj doob gaya', 'Paani peena hai', 'Swimming class se aa raha tha', 'Paani ki tanki', 'पानी पी लो',
  // "daura" / tour / "fit"
  'Minister ka daura hai', 'Woh bilkul fit hain', 'Fitness class mein tha', 'Gym jaate hain roz',
  // "stroke" figurative / "lakh"
  'Stroke of luck tha', 'Do lakh ka loan', 'Brush stroke jaisa',
  // "dil" / heart figurative
  'Dil se shukriya', 'Dil khush ho gaya', 'Heart shape ka cake',
  // "gir" / fall figurative / prices
  'Petrol ke daam gir gaye', 'Share market gir gaya',
  // "khoon" figurative
  'Khoon ka rishta hai', 'Blood group B positive hai', 'Blood test ki report aayi',
  // "saans" figurative
  'Saans lene ki fursat nahi kaam mein', 
  // "zeher" figurative / medicine routine
  'Yeh khana zeher jaisa tikha hai', 'Roz ki goli kha li hai subah',
  // "accident" negated / insurance
  'Koi accident nahi hua', 'Accident insurance ka call hai',
  // generic call chatter
  'Hello hello sunai de raha hai', 'Ji haan boliye', 'Main Maninagar se bol raha hoon', 'Mera naam Ramesh hai', 'Thank you sir',
  'Network weak hai', 'Ek minute rukiye', 'Aap kaun bol rahe ho', 'Kya main sahi number pe call kar raha hoon',
  'Hello, can you hear me?', 'My name is Priya', 'I am calling from Satellite', 'Please wait one second', 'The road is blocked by traffic',
  'Goal ho gaya match mein', 'Ganesh mandir ke paas rehte hain', 'Bacche school gaye hain', 'Pune se mehmaan aaye hain',
];
