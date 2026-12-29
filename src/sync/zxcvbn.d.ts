declare module 'zxcvbn' {
  export default function zxcvbn(password: string): {
    score: 0 | 1 | 2 | 3 | 4;
    feedback: { warning: string; suggestions: string[] };
  };
}
